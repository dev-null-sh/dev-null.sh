<?php

declare(strict_types=1);

use App\Actions\CreateCommitRestoration;
use App\Actions\DeleteCommit;
use App\Actions\DeleteCommitContent;
use App\Actions\UpdateCommitHotScores;
use App\Dto\ThreadEngagement;
use App\Enums\UserUpdate;
use App\Events\UsersUpdated;
use App\Jobs\EraseDeletedCommit;
use App\Models\Commit;
use App\Models\CommitImage;
use App\Models\CommitReport;
use App\Models\Guild;
use App\Models\Notification;
use App\Models\User;
use App\Services\TheAlgorithm;
use Database\Factories\CommitFactory;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;

it('deletes a commit and only clears recaps directly linked to it', function (bool $isReply): void {
    $root = Commit::factory()->create();
    $commit = $isReply ? Commit::factory()->for($root, 'parent')->create() : $root;
    $headline = $root->headlines()->create(['name' => 'Vector databases', 'summary' => 'A recap of the deleted source.', 'summary_created_at' => now()]);

    $action = resolve(DeleteCommit::class);

    $action->handle($commit);

    $this->assertSoftDeleted($commit);
    expect($headline->refresh()->summary)->toBe($isReply ? 'A recap of the deleted source.' : null);
})->with(['root' => false, 'reply' => true]);

it('keeps the replies of a deleted commit', function (): void {
    $commit = Commit::factory()->create();
    $reply = Commit::factory()->for($commit, 'parent')->create();

    resolve(DeleteCommit::class)->handle($commit);

    $this->assertNotSoftDeleted($reply);
});

it('keeps the quotes of a deleted commit', function (): void {
    $commit = Commit::factory()->create();
    $quote = Commit::factory()->for($commit, 'quotedCommit')->create();

    resolve(DeleteCommit::class)->handle($commit);

    $this->assertNotSoftDeleted($quote);
});

it('keeps the images of a deleted commit until the undo window closes', function (): void {
    Storage::fake();
    Queue::fake();

    $commit = Commit::factory()->create();
    $image = CommitImage::factory()->for($commit)->create();
    Storage::disk()->put($image->path, 'image');

    resolve(DeleteCommit::class)->handle($commit);

    $this->assertModelExists($image);
    Storage::disk()->assertExists($image->path);

    Queue::assertPushed(
        EraseDeletedCommit::class,
        fn (EraseDeletedCommit $job): bool => $job->commit->is($commit)
            && $job->delay instanceof DateTimeInterface
            && now()->addSeconds(30)->equalTo($job->delay),
    );
});

it('does not queue the erasure again for a commit already deleted', function (): void {
    $commit = Commit::factory()->create();
    resolve(DeleteCommit::class)->handle($commit);
    Queue::fake();

    resolve(DeleteCommit::class)->handle($commit);

    Queue::assertNothingPushed();
});

it('keeps reports on a deleted commit and its replies and quotes', function (): void {
    $commit = Commit::factory()->create();
    $report = CommitReport::factory()->for($commit)->create();
    $replyReport = CommitReport::factory()->for(Commit::factory()->for($commit, 'parent'))->create();
    $quoteReport = CommitReport::factory()->for(Commit::factory()->for($commit, 'quotedCommit'))->create();

    resolve(DeleteCommit::class)->handle($commit);

    expect(CommitReport::query()->pluck('id')->sort()->values()->all())
        ->toBe(collect([$report->id, $replyReport->id, $quoteReport->id])->sort()->values()->all());
});

it('lowers the thread when a reply is deleted', function (): void {
    $commit = Commit::factory()->create();
    $reply = Commit::factory()->for($commit, 'parent')->create();
    resolve(UpdateCommitHotScores::class)->handle([$commit->id]);

    resolve(DeleteCommit::class)->handle($reply);

    expect($commit->fresh()->hot_score)
        ->toEqualWithDelta(resolve(TheAlgorithm::class)->score($commit->created_at, ThreadEngagement::none()), 1e-9);
});

it('lowers the quoted thread when a quote is deleted', function (): void {
    $commit = Commit::factory()->create();
    $quote = Commit::factory()->for($commit, 'quotedCommit')->create();
    resolve(UpdateCommitHotScores::class)->handle([$commit->id]);

    resolve(DeleteCommit::class)->handle($quote);

    expect($commit->fresh()->hot_score)
        ->toEqualWithDelta(resolve(TheAlgorithm::class)->score($commit->created_at, ThreadEngagement::none()), 1e-9);
});

it('keeps reports while applying the undo window to images', function (bool $undo): void {
    Storage::fake();
    Queue::fake();

    $commit = Commit::factory()->create();
    $report = CommitReport::factory()->for($commit)->create();
    $image = CommitImage::factory()->for($commit)->create();
    Storage::disk()->put($image->path, 'image');

    $deleted = resolve(DeleteCommit::class)->handle($commit);

    $this->assertModelExists($report);
    $this->assertModelExists($image);
    Storage::disk()->assertExists($image->path);

    $this->travel(29)->seconds();

    if ($undo) {
        resolve(CreateCommitRestoration::class)->handle($deleted);
    }

    $this->travel(1)->seconds();
    resolve(DeleteCommitContent::class)->handle($deleted);

    $this->assertModelExists($report);

    if ($undo) {
        $this->assertNotSoftDeleted($commit);
        $this->assertModelExists($image);
        Storage::disk()->assertExists($image->path);
    } else {
        $this->assertSoftDeleted($commit);
        $this->assertModelMissing($image);
        Storage::disk()->assertMissing($image->path);
    }
})->with([false, true]);

it('removes the notifications of a deleted commit and those about its replies and quotes, keeping the rest', function (): void {
    $commit = Commit::factory()->create();
    $starred = Notification::factory()->starred()->create(['commit_id' => $commit->id, 'subject_id' => $commit->id]);
    $replied = Notification::factory()->replied($commit)->create();
    $quoted = Notification::factory()->quoted()->create();
    $quoted->commit->quotedCommit()->associate($commit)->save();
    $mentionedInReply = Notification::factory()->mentioned()->create();
    $mentionedInReply->commit->parent()->associate($commit)->save();
    $unrelated = Notification::factory()->replied()->create();

    resolve(DeleteCommit::class)->handle($commit);

    expect(Notification::query()->pluck('id')->sort()->values()->all())
        ->toBe(collect([$mentionedInReply->id, $unrelated->id])->sort()->values()->all())
        ->and($starred->fresh())->toBeNull()
        ->and($replied->fresh())->toBeNull()
        ->and($quoted->fresh())->toBeNull();
});

it('has the followers of a live author read the latest commit on their rail again', function (bool $isLive, Closure $state, bool $isTold): void {
    Event::fake([UsersUpdated::class]);
    $author = $isLive ? User::factory()->live()->create() : User::factory()->create();
    $followers = User::factory()->count(2)->create()->each(fn (User $follower) => $follower->following()->attach($author));
    $commit = $state(Commit::factory()->for($author))->create();

    resolve(DeleteCommit::class)->handle($commit);

    $told = Event::dispatched(UsersUpdated::class, fn (UsersUpdated $event): bool => $event->update === UserUpdate::Live)
        ->flatMap(fn (array $event): array => $event[0]->userIds)->all();

    expect($told)->toEqualCanonicalizing($isTold ? $followers->modelKeys() : []);
})->with([
    'live and approved' => [true, fn (CommitFactory $commit): CommitFactory => $commit, true],
    'not live' => [false, fn (CommitFactory $commit): CommitFactory => $commit, false],
    'live but never approved' => [true, fn (CommitFactory $commit): CommitFactory => $commit->pending(), false],
    'a reply, which the rail never shows' => [true, fn (CommitFactory $commit): CommitFactory => $commit->for(Commit::factory(), 'parent'), false],
    'on a guild board, which the rail never shows' => [true, fn (CommitFactory $commit): CommitFactory => $commit->for(Guild::factory()), false],
]);
