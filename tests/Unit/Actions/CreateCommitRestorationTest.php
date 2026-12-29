<?php

declare(strict_types=1);

use App\Actions\CreateCommitRestoration;
use App\Actions\DeleteCommit;
use App\Actions\DeleteUser;
use App\Actions\UpdateCommitHotScores;
use App\Dto\ThreadEngagement;
use App\Enums\UserUpdate;
use App\Events\UsersUpdated;
use App\Models\Commit;
use App\Models\Guild;
use App\Models\User;
use App\Services\TheAlgorithm;
use Database\Factories\CommitFactory;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\Event;

it('restores a commit within its undo window', function (): void {
    $commit = Commit::factory()->create();
    $deleted = resolve(DeleteCommit::class)->handle($commit);
    $this->travel(29)->seconds();

    resolve(CreateCommitRestoration::class)->handle($deleted);

    $this->assertNotSoftDeleted($commit);
});

it('checks the current deadline instead of a stale model timestamp', function (): void {
    $commit = Commit::factory()->create();
    $deleted = resolve(DeleteCommit::class)->handle($commit);
    $deleted->forceFill(['deleted_at' => now()->addHour()]);
    $this->travel(30)->seconds();

    resolve(CreateCommitRestoration::class)->handle($deleted);

    $this->assertSoftDeleted($commit);
});

it('does not extend the recovery window for a repeated stale delete', function (): void {
    $commit = Commit::factory()->create();
    $action = resolve(DeleteCommit::class);
    $deleted = $action->handle($commit);
    $deadline = $deleted->deleted_at;
    $this->travel(20)->seconds();

    expect($action->handle($commit)->deleted_at)->toEqual($deadline);
    expect($deleted->refresh()->deleted_at)->toEqual($deadline);
});

it('cannot restore with stale models after deleting the account', function (): void {
    $commit = Commit::factory()->create();
    $owner = $commit->user;
    $deleted = resolve(DeleteCommit::class)->handle($commit);
    resolve(DeleteUser::class)->handle($owner);

    expect(fn () => resolve(CreateCommitRestoration::class)->handle($deleted))->toThrow(ModelNotFoundException::class);
    expect(Commit::withTrashed()->count())->toBe(0);
});

it('cannot restore an authorless reply left by account deletion from a stale model', function (): void {
    $parent = Commit::factory()->create();
    $reply = Commit::factory()->for($parent, 'parent')->create();
    Commit::factory()->for($reply, 'parent')->create();
    $owner = $reply->user;
    $deleted = resolve(DeleteCommit::class)->handle($reply);

    resolve(DeleteUser::class)->handle($owner);
    resolve(CreateCommitRestoration::class)->handle($deleted);

    $this->assertSoftDeleted($reply);
    expect($reply->refresh()->user_id)->toBeNull()
        ->and($reply->toArray())->not->toHaveKeys(['body', 'user', 'user_id']);
});

it('restores the thread score when a deleted reply returns', function (): void {
    $commit = Commit::factory()->create();
    $reply = Commit::factory()->for($commit, 'parent')->create();
    resolve(UpdateCommitHotScores::class)->handle([$commit->id]);
    $deleted = resolve(DeleteCommit::class)->handle($reply);

    resolve(CreateCommitRestoration::class)->handle($deleted);

    expect($commit->fresh()->hot_score)
        ->toEqualWithDelta(resolve(TheAlgorithm::class)->score($commit->created_at, new ThreadEngagement(stargazers: 0, quoters: 0, repliers: 1, repliersAnsweredByAuthor: 0)), 1e-9);
});

it('has the followers of a live author read the restored latest commit on their rail again', function (bool $isLive, Closure $state, bool $isTold): void {
    $author = $isLive ? User::factory()->live()->create() : User::factory()->create();
    $followers = User::factory()->count(2)->create()->each(fn (User $follower) => $follower->following()->attach($author));
    $deleted = resolve(DeleteCommit::class)->handle($state(Commit::factory()->for($author))->create());
    Event::fake([UsersUpdated::class]);

    resolve(CreateCommitRestoration::class)->handle($deleted);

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
