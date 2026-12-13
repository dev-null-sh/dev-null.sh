<?php

declare(strict_types=1);

use App\Models\Commit;
use App\Models\User;

it('awards repeated pastéis to commits and their author even with the recipient mode off', function (): void {
    $sender = User::factory()->create(['pasteis_mode' => true]);
    $recipient = User::factory()->create(['pasteis_mode' => false]);
    $commit = Commit::factory()->for($recipient)->create();
    $otherCommit = Commit::factory()->for($recipient)->create();

    $this->actingAs($sender)->postJson(route('commit-pastel.store', $commit))
        ->assertOk()->assertJsonPath('pasteis_count', 1)->assertJsonPath('remaining', 9);
    $this->postJson(route('commit-pastel.store', $commit))
        ->assertOk()->assertJsonPath('pasteis_count', 2)->assertJsonPath('remaining', 8);
    $this->postJson(route('commit-pastel.store', $otherCommit))
        ->assertOk()->assertJsonPath('pasteis_count', 1)->assertJsonPath('remaining', 7);

    expect($recipient->refresh()->pasteis_received)->toBe(3)
        ->and($recipient->pasteis_mode)->toBeFalse()
        ->and($sender->refresh()->pasteis_received)->toBe(0);

    $this->get(route('user.show', $recipient))->assertInertia(fn ($page) => $page
        ->where('pasteisReceived', 3)
        ->where('auth.pasteis.remaining', 7));
    $this->actingAs($recipient)->get(route('user.show', $recipient))->assertInertia(fn ($page) => $page
        ->where('pasteisReceived', null)
        ->where('auth.pasteis', null));
});

it('shares ten awards across posts and restores the allowance at midnight UTC, not after 24 hours', function (): void {
    $this->travelTo(now()->setDate(2026, 10, 16)->setTime(23, 59, 59));
    $sender = User::factory()->create(['pasteis_mode' => true]);
    $recipient = User::factory()->create();
    $commit = Commit::factory()->for($recipient)->create();
    $otherCommit = Commit::factory()->for($recipient)->create();

    for ($award = 1; $award <= 10; $award++) {
        $this->actingAs($sender)->postJson(route('commit-pastel.store', $commit))
            ->assertOk()->assertJsonPath('pasteis_count', $award)->assertJsonPath('remaining', 10 - $award);
    }

    $this->postJson(route('commit-pastel.store', $otherCommit))
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['pastel' => 'you ran out of pastéis. wait until tomorrow.']);

    expect($otherCommit->refresh()->pasteis_count)->toBe(0)
        ->and($recipient->refresh()->pasteis_received)->toBe(10);

    $this->travel(1)->seconds();

    $this->postJson(route('commit-pastel.store', $otherCommit))
        ->assertOk()->assertJsonPath('pasteis_count', 1)->assertJsonPath('remaining', 9)
        ->assertJsonPath('day', '2026-10-17');

    expect($recipient->refresh()->pasteis_received)->toBe(11);
});

it('returns 403 when awarding is disabled or the commit belongs to the sender', function (bool $own): void {
    $sender = User::factory()->create(['pasteis_mode' => $own]);
    $recipient = $own ? $sender : User::factory()->create();
    $commit = Commit::factory()->for($recipient)->create();

    $this->actingAs($sender)->postJson(route('commit-pastel.store', $commit))->assertForbidden();

    expect($commit->refresh()->pasteis_count)->toBe(0)
        ->and($recipient->refresh()->pasteis_received)->toBe(0)
        ->and($sender->refresh()->pasteisRemaining())->toBe(10);
})->with([true, false]);

it('returns 404 for unavailable commits without spending an award', function (string $state): void {
    $sender = User::factory()->create(['pasteis_mode' => true]);
    $commit = Commit::factory()->{$state}()->create();

    $this->actingAs($sender)->postJson(route('commit-pastel.store', $commit))->assertNotFound();

    expect($commit->refresh()->pasteis_count)->toBe(0)
        ->and($commit->user->pasteis_received)->toBe(0)
        ->and($sender->refresh()->pasteisRemaining())->toBe(10);
})->with(['pending', 'rejected', 'trashed']);

it('returns 404 across a block in either direction without spending an award', function (bool $senderBlocks): void {
    $sender = User::factory()->create(['pasteis_mode' => true]);
    $commit = Commit::factory()->create();
    $senderBlocks ? $sender->blocking()->attach($commit->user) : $commit->user->blocking()->attach($sender);

    $this->actingAs($sender)->postJson(route('commit-pastel.store', $commit))->assertNotFound();

    expect($commit->refresh()->pasteis_count)->toBe(0)
        ->and($sender->refresh()->pasteisRemaining())->toBe(10);
})->with([true, false]);

it('returns 401 for guests', function (): void {
    $commit = Commit::factory()->create();

    $this->postJson(route('commit-pastel.store', $commit))->assertUnauthorized();

    expect($commit->refresh()->pasteis_count)->toBe(0);
});

it('records who gave a commit pastéis and how many each', function (): void {
    $first = User::factory()->create(['pasteis_mode' => true]);
    $second = User::factory()->create(['pasteis_mode' => true]);
    $commit = Commit::factory()->create();

    $this->actingAs($first)->postJson(route('commit-pastel.store', $commit))->assertOk();
    $this->postJson(route('commit-pastel.store', $commit))->assertOk();
    $this->actingAs($second)->postJson(route('commit-pastel.store', $commit))->assertOk();

    expect($commit->pastelGivers()->get()->mapWithKeys(fn (User $giver): array => [$giver->id => $giver->pivot->count])->all())
        ->toEqual([$first->id => 2, $second->id => 1]);
});

it('lists who gave their commit pastéis, latest first, with how many each gave', function (): void {
    $user = User::factory()->create();
    $commit = Commit::factory()->for($user)->create();
    $first = User::factory()->create(['handle' => 'first']);
    $second = User::factory()->create(['handle' => 'second']);

    $commit->pastelGivers()->attach($first, ['count' => 3, 'updated_at' => now()->subMinute()]);
    $commit->pastelGivers()->attach($second, ['count' => 1]);
    Commit::factory()->for($user)->create()->pastelGivers()->attach(User::factory()->create(), ['count' => 1]);

    $this->actingAs($user)->getJson(route('commit-pastel.index', $commit))
        ->assertOk()
        ->assertJsonPath('data.0.id', $second->id)
        ->assertJsonPath('data.0.handle', 'second')
        ->assertJsonPath('data.0.avatar_url', $second->avatar_url)
        ->assertJsonPath('data.0.pasteis', 1)
        ->assertJsonMissingPath('data.0.pivot')
        ->assertJsonMissingPath('data.0.email')
        ->assertJsonPath('data.1.handle', 'first')
        ->assertJsonPath('data.1.pasteis', 3)
        ->assertJsonCount(2, 'data')
        ->assertJsonPath('next_cursor', null);
});

it('moves a giver to the top when they give again', function (): void {
    $user = User::factory()->create();
    $commit = Commit::factory()->for($user)->create();
    $earlier = User::factory()->create(['pasteis_mode' => true]);
    $later = User::factory()->create(['pasteis_mode' => true]);

    $this->actingAs($earlier)->postJson(route('commit-pastel.store', $commit))->assertOk();
    $this->travel(1)->minute();
    $this->actingAs($later)->postJson(route('commit-pastel.store', $commit))->assertOk();
    $this->travel(1)->minute();
    $this->actingAs($earlier)->postJson(route('commit-pastel.store', $commit))->assertOk();

    $this->actingAs($user)->getJson(route('commit-pastel.index', $commit))
        ->assertOk()
        ->assertJsonPath('data.0.id', $earlier->id)
        ->assertJsonPath('data.0.pasteis', 2)
        ->assertJsonPath('data.1.id', $later->id);
});

it('lists who gave their commit pastéis in pages', function (): void {
    $user = User::factory()->create();
    $commit = Commit::factory()->for($user)->create();

    User::factory()->count(21)->create()->each(fn (User $giver) => $commit->pastelGivers()->attach($giver, ['count' => 1]));

    $page = $this->actingAs($user)->getJson(route('commit-pastel.index', $commit))
        ->assertOk()
        ->assertJsonCount(20, 'data');

    $this->getJson(route('commit-pastel.index', ['commit' => $commit, 'cursor' => $page->json('next_cursor')]))
        ->assertOk()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('next_cursor', null);
});

it('leaves out who gave their commit pastéis across a block in either direction', function (bool $userBlocks): void {
    $user = User::factory()->create();
    $commit = Commit::factory()->for($user)->create();
    $blocked = User::factory()->create();

    $commit->pastelGivers()->attach($blocked, ['count' => 1]);
    $userBlocks ? $user->blocking()->attach($blocked) : $blocked->blocking()->attach($user);

    $this->actingAs($user)->getJson(route('commit-pastel.index', $commit))
        ->assertOk()
        ->assertJsonCount(0, 'data');
})->with([true, false]);

it('may not list who gave pastéis to the commit of someone else', function (): void {
    $commit = Commit::factory()->create();

    $commit->pastelGivers()->attach(User::factory()->create(), ['count' => 1]);

    $this->actingAs(User::factory()->create())
        ->getJson(route('commit-pastel.index', $commit))
        ->assertNotFound();
});

it('requires authentication to list who gave a commit pastéis', function (): void {
    $this->getJson(route('commit-pastel.index', Commit::factory()->create()))
        ->assertUnauthorized();
});
