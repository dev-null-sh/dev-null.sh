<?php

declare(strict_types=1);

use App\Actions\CreateTomFriendship;
use App\Actions\UpdateCommitStatuses;
use App\Dto\ThreadEngagement;
use App\Enums\CommitStatus;
use App\Enums\UserUpdate;
use App\Events\UsersUpdated;
use App\Jobs\CheckUserLevel;
use App\Jobs\ReplyAsTom;
use App\Models\Commit;
use App\Models\Guild;
use App\Models\Headline;
use App\Models\User;
use App\Services\TheAlgorithm;
use Database\Factories\CommitFactory;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Queue;

it('may approve many commits', function (): void {
    $commits = Commit::factory()->pending()->count(2)->create();
    $other = Commit::factory()->pending()->create();

    $action = resolve(UpdateCommitStatuses::class);

    $action->handle($commits->modelKeys(), CommitStatus::Approved);

    foreach ($commits as $commit) {
        expect($commit->refresh()->status)->toBe(CommitStatus::Approved);
    }

    expect($other->refresh()->status)->toBe(CommitStatus::Pending);
});

it('only clears recaps directly linked to rejected sources', function (bool $isReply): void {
    $headline = Headline::factory()->create(['summary' => 'A recap containing a rejected source.', 'summary_created_at' => now()]);
    $unrelated = Headline::factory()->create(['summary' => 'An unrelated recap.', 'summary_created_at' => now()]);
    $root = Commit::factory()->hasAttached($headline)->create();
    $commit = $isReply ? Commit::factory()->for($root, 'parent')->create() : $root;

    resolve(UpdateCommitStatuses::class)->handle([$commit->id], CommitStatus::Rejected);

    expect($commit->refresh()->status)->toBe(CommitStatus::Rejected)
        ->and($headline->refresh()->summary)->toBe($isReply ? 'A recap containing a rejected source.' : null)
        ->and($unrelated->refresh()->summary)->toBe('An unrelated recap.')
        ->and($unrelated->summary_created_at?->toDateTimeString())->toBe(now()->toDateTimeString());
})->with(['root' => false, 'reply' => true]);

it('queues direct replies to Tom in bulk without per-reply queries', function (): void {
    config(['ai.providers.opencode.key' => 'test', 'ai.providers.openai.key' => 'test']);
    $tom = User::factory()->create(['handle' => 'tom', 'github_id' => CreateTomFriendship::GITHUB_ID]);

    $queryCounts = collect([2, 6])->map(function (int $count) use ($tom): int {
        $parents = Commit::factory()->for($tom)->count($count)->create(['body' => 'A developer community.']);
        $replies = $parents->map(fn (Commit $parent): Commit => Commit::factory()->pending()->for($parent, 'parent')->create(['body' => 'Thanks for explaining!']));
        Queue::fake([ReplyAsTom::class, CheckUserLevel::class]);
        DB::flushQueryLog();
        DB::enableQueryLog();

        try {
            resolve(UpdateCommitStatuses::class)->handle($replies->modelKeys(), CommitStatus::Approved);
            $queryCount = count(DB::getQueryLog());
        } finally {
            DB::disableQueryLog();
        }

        Queue::assertPushed(ReplyAsTom::class, $count);
        foreach ($replies as $reply) {
            Queue::assertPushed(ReplyAsTom::class, fn (ReplyAsTom $job): bool => $job->commitId === $reply->id);
            expect($reply->fresh()->status)->toBe(CommitStatus::Approved);
        }

        return $queryCount;
    });

    expect($queryCounts[1])->toBe($queryCounts[0]);
});

it('may only update the commits that are still pending', function (): void {
    $pending = Commit::factory()->pending()->create();
    $rejected = Commit::factory()->rejected()->create();

    $action = resolve(UpdateCommitStatuses::class);

    $action->handle([$pending->id, $rejected->id], CommitStatus::Approved, onlyPending: true);

    expect($pending->refresh()->status)->toBe(CommitStatus::Approved)
        ->and($rejected->refresh()->status)->toBe(CommitStatus::Rejected);
});

it('notifies the parent authors of the approved replies', function (): void {
    $parent = Commit::factory()->create();
    $replies = Commit::factory()->pending()->for($parent, 'parent')->count(2)->create();
    $rejected = Commit::factory()->rejected()->for($parent, 'parent')->create();

    $action = resolve(UpdateCommitStatuses::class);

    $action->handle([...$replies->modelKeys(), $rejected->id], CommitStatus::Approved, onlyPending: true);

    expect($parent->user->notifications()->pluck('commit_id')->all())
        ->toEqualCanonicalizing($replies->modelKeys());
});

it('notifies the quoted authors of the approved quotes', function (): void {
    $quoted = Commit::factory()->create();
    $quotes = Commit::factory()->pending()->for($quoted, 'quotedCommit')->count(2)->create();
    $rejected = Commit::factory()->rejected()->for($quoted, 'quotedCommit')->create();

    $action = resolve(UpdateCommitStatuses::class);

    $action->handle([...$quotes->modelKeys(), $rejected->id], CommitStatus::Approved, onlyPending: true);

    expect($quoted->user->notifications()->pluck('commit_id')->all())
        ->toEqualCanonicalizing($quotes->modelKeys());
});

it("tells the author's followers about their first commit once it is approved", function (): void {
    $author = User::factory()->create();
    $follower = User::factory()->create();
    $author->followers()->attach($follower);
    $commit = Commit::factory()->for($author)->pending()->create();

    resolve(UpdateCommitStatuses::class)->handle([$commit->id], CommitStatus::Approved);

    expect($follower->notifications()->sole()->commit_id)->toBe($commit->id);
});

it('lifts the thread when a reply is approved', function (): void {
    $commit = Commit::factory()->create();
    $reply = Commit::factory()->pending()->for($commit, 'parent')->create();

    resolve(UpdateCommitStatuses::class)->handle([$reply->id], CommitStatus::Approved);

    expect($commit->fresh()->hot_score)
        ->toEqualWithDelta(resolve(TheAlgorithm::class)->score($commit->created_at, new ThreadEngagement(stargazers: 0, quoters: 0, repliers: 1, repliersAnsweredByAuthor: 0)), 1e-9);
});

it('lifts the quoted thread when a quote is approved', function (): void {
    $commit = Commit::factory()->create();
    $quote = Commit::factory()->pending()->for($commit, 'quotedCommit')->create();

    resolve(UpdateCommitStatuses::class)->handle([$quote->id], CommitStatus::Approved);

    expect($commit->fresh()->hot_score)
        ->toEqualWithDelta(resolve(TheAlgorithm::class)->score($commit->created_at, new ThreadEngagement(stargazers: 0, quoters: 1, repliers: 0, repliersAnsweredByAuthor: 0)), 1e-9);
});

it('has the followers of a live author read their latest commit on their rail again once moderation shows or hides it', function (Closure $state, CommitStatus $status, bool $isTold): void {
    $author = User::factory()->live()->create();
    $followers = User::factory()->count(2)->create()->each(fn (User $follower) => $follower->following()->attach($author));
    $offline = User::factory()->create();
    $offline->followers()->attach(User::factory()->create());
    $commits = [$state(Commit::factory()->for($author))->create(), $state(Commit::factory()->for($offline))->create()];
    Event::fake([UsersUpdated::class]);

    resolve(UpdateCommitStatuses::class)->handle(array_map(fn (Commit $commit): string => $commit->id, $commits), $status);

    $told = Event::dispatched(UsersUpdated::class, fn (UsersUpdated $event): bool => $event->update === UserUpdate::Live)
        ->flatMap(fn (array $event): array => $event[0]->userIds)->all();

    expect($told)->toEqualCanonicalizing($isTold ? $followers->modelKeys() : []);
})->with([
    'approved' => [fn (CommitFactory $commit): CommitFactory => $commit->pending(), CommitStatus::Approved, true],
    'hidden after approval' => [fn (CommitFactory $commit): CommitFactory => $commit, CommitStatus::Rejected, true],
    'rejected before anyone saw it' => [fn (CommitFactory $commit): CommitFactory => $commit->pending(), CommitStatus::Rejected, false],
    'an approved reply, which the rail never shows' => [fn (CommitFactory $commit): CommitFactory => $commit->pending()->for(Commit::factory(), 'parent'), CommitStatus::Approved, false],
    'an approved guild board commit, which the rail never shows' => [fn (CommitFactory $commit): CommitFactory => $commit->pending()->for(Guild::factory()), CommitStatus::Approved, false],
]);
