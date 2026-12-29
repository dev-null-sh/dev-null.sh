<?php

declare(strict_types=1);

use App\Enums\OrganizationRole;
use App\Models\Commit;
use App\Models\Organization;
use App\Models\User;

beforeEach(function (): void {
    $this->user = User::factory()->create(['pasteis_mode' => true]);
    $this->keyPair = apiKeyPairFor($this->user);
});

it('gives a commit a pastel and answers with its count, what is left today and what its author has been given', function (): void {
    $this->travelTo(now()->setDate(2026, 10, 17)->setTime(15, 30));
    $author = User::factory()->create(['pasteis_mode' => false, 'pasteis_received' => 4]);
    $commit = Commit::factory()->for($author)->create(['pasteis_count' => 2]);

    $response = signedApiRequest($this->keyPair, 'POST', route('api-commit-pastel.store', $commit));

    $response->assertOk()
        ->assertJsonPath('data.id', $commit->id)
        ->assertJsonPath('data.pasteis_count', 3)
        ->assertJsonPath('pasteis_remaining', 9)
        ->assertJsonPath('pasteis_resets_at', '2026-10-18T00:00:00Z')
        ->assertJsonPath('author_pasteis_received', 5);

    expect($commit->refresh()->pasteis_count)->toBe(3)
        ->and($author->refresh()->pasteis_received)->toBe(5)
        ->and($this->user->refresh()->pasteisRemaining())->toBe(9);
});

it('answers with the commit as the commit endpoint shows it', function (): void {
    $commit = Commit::factory()->create();
    Commit::factory()->for($commit, 'parent')->create();

    $response = signedApiRequest($this->keyPair, 'POST', route('api-commit-pastel.store', $commit));

    $response->assertOk()
        ->assertJsonPath('data', signedApiRequest($this->keyPair, 'GET', route('api-commit.show', $commit))->json('data'));
});

it('gives ten a day across commits, then says the user ran out until midnight UTC', function (): void {
    $this->travelTo(now()->setDate(2026, 10, 16)->setTime(23, 59, 59));
    $commit = Commit::factory()->create();
    $otherCommit = Commit::factory()->create();

    for ($given = 1; $given <= User::DAILY_PASTEIS; $given++) {
        signedApiRequest($this->keyPair, 'POST', route('api-commit-pastel.store', $commit))
            ->assertOk()
            ->assertJsonPath('data.pasteis_count', $given)
            ->assertJsonPath('pasteis_remaining', User::DAILY_PASTEIS - $given);
    }

    signedApiRequest($this->keyPair, 'POST', route('api-commit-pastel.store', $otherCommit))
        ->assertUnprocessable()
        ->assertExactJson(['message' => 'you ran out of pastéis. wait until tomorrow.', 'code' => 'pasteis_exhausted']);

    expect($otherCommit->refresh()->pasteis_count)->toBe(0);

    $this->travel(1)->seconds();

    signedApiRequest($this->keyPair, 'POST', route('api-commit-pastel.store', $otherCommit))
        ->assertOk()
        ->assertJsonPath('data.pasteis_count', 1)
        ->assertJsonPath('pasteis_remaining', 9)
        ->assertJsonPath('pasteis_resets_at', '2026-10-18T00:00:00Z');
});

it('may not give a pastel with pastéis mode off', function (): void {
    $this->user->update(['pasteis_mode' => false]);
    $commit = Commit::factory()->create();

    signedApiRequest($this->keyPair, 'POST', route('api-commit-pastel.store', $commit))
        ->assertForbidden()
        ->assertJsonPath('message', 'Turn on pastéis mode to give pastéis.');

    expect($commit->refresh()->pasteis_count)->toBe(0)
        ->and($this->user->refresh()->pasteisRemaining())->toBe(User::DAILY_PASTEIS);
});

it('may not give their own commit a pastel, as on the web', function (Closure $commit): void {
    $commit = $commit($this->user);

    signedApiRequest($this->keyPair, 'POST', route('api-commit-pastel.store', $commit))
        ->assertForbidden()
        ->assertJsonPath('message', 'You cannot award your own commit.');

    expect($commit->refresh()->pasteis_count)->toBe(0)
        ->and($this->user->refresh()->pasteis_received)->toBe(0);
})->with([
    'approved' => fn (User $user): Commit => Commit::factory()->for($user)->create(),
    'pending' => fn (User $user): Commit => Commit::factory()->for($user)->pending()->create(),
]);

it('may not give a pastel to a commit the user may not see, without spending one', function (string $state): void {
    $commit = Commit::factory()->{$state}()->create();

    signedApiRequest($this->keyPair, 'POST', route('api-commit-pastel.store', $commit))->assertNotFound();

    expect($commit->refresh()->pasteis_count)->toBe(0)
        ->and($this->user->refresh()->pasteisRemaining())->toBe(User::DAILY_PASTEIS);
})->with(['pending', 'rejected', 'trashed']);

it('may not give a pastel across a block', function (Closure $block): void {
    $commit = Commit::factory()->create();

    $block($this->user, $commit->user);

    signedApiRequest($this->keyPair, 'POST', route('api-commit-pastel.store', $commit))->assertNotFound();

    expect($commit->refresh()->pasteis_count)->toBe(0);
})->with([
    'blocking' => fn (User $user, User $author) => $user->blocking()->attach($author),
    'blocked' => fn (User $user, User $author) => $author->blocking()->attach($user),
]);

it('shares the web limit of 60 a minute', function (): void {
    $commit = Commit::factory()->for($this->user)->create();

    foreach (range(1, 60) as $attempt) {
        $this->actingAs($this->user)->postJson(route('commit-pastel.store', $commit))->assertForbidden();
    }

    signedApiRequest($this->keyPair, 'POST', route('api-commit-pastel.store', $commit))
        ->assertTooManyRequests()
        ->assertJsonPath('code', 'rate_limited');
});

it('rejects requests that are not signed', function (): void {
    $commit = Commit::factory()->create();

    $this->postJson(route('api-commit-pastel.store', $commit))->assertUnauthorized();

    expect($commit->refresh()->pasteis_count)->toBe(0);
});

it('keeps the pastéis minute limit apart from the other signed-in limits', function (): void {
    $commit = Commit::factory()->create();

    foreach (range(1, 10) as $attempt) {
        signedApiRequest($this->keyPair, 'POST', route('api-commit-pastel.store', $commit))->assertOk();
    }

    signedApiRequest($this->keyPair, 'POST', route('api-issue.store'))->assertUnprocessable();
    signedApiRequest($this->keyPair, 'POST', route('api-organization-admin.store', 'nobody-here'))->assertNotFound();
});

it('lists who gave their commit pastéis, latest first, with how many each gave, as the web does', function (): void {
    $commit = Commit::factory()->for($this->user)->create();
    $first = User::factory()->create(['handle' => 'first']);
    $second = User::factory()->create(['handle' => 'second']);

    $commit->pastelGivers()->attach($first, ['count' => 3, 'updated_at' => now()->subMinute()]);
    $commit->pastelGivers()->attach($second, ['count' => 1]);
    Commit::factory()->for($this->user)->create()->pastelGivers()->attach(User::factory()->create(), ['count' => 1]);

    $response = signedApiRequest($this->keyPair, 'GET', route('api-commit-pastel.index', $commit));

    $response->assertOk()
        ->assertJsonPath('data.0.id', $second->id)
        ->assertJsonPath('data.0.handle', 'second')
        ->assertJsonPath('data.0.lane', $second->lane())
        ->assertJsonPath('data.0.pasteis', 1)
        ->assertJsonMissingPath('data.0.pivot')
        ->assertJsonMissingPath('data.0.email')
        ->assertJsonPath('data.1.handle', 'first')
        ->assertJsonPath('data.1.pasteis', 3)
        ->assertJsonCount(2, 'data')
        ->assertJsonPath('meta.next_cursor', null);
});

it('moves a giver to the top of the list when they give again', function (): void {
    $commit = Commit::factory()->for($this->user)->create();
    $earlier = User::factory()->create(['pasteis_mode' => true]);
    $later = User::factory()->create(['pasteis_mode' => true]);

    signedApiRequest(apiKeyPairFor($earlier), 'POST', route('api-commit-pastel.store', $commit))->assertOk();
    $this->travel(1)->minute();
    signedApiRequest(apiKeyPairFor($later), 'POST', route('api-commit-pastel.store', $commit))->assertOk();
    $this->travel(1)->minute();
    signedApiRequest(apiKeyPairFor($earlier), 'POST', route('api-commit-pastel.store', $commit))->assertOk();

    signedApiRequest($this->keyPair, 'GET', route('api-commit-pastel.index', $commit))
        ->assertOk()
        ->assertJsonPath('data.0.id', $earlier->id)
        ->assertJsonPath('data.0.pasteis', 2)
        ->assertJsonPath('data.1.id', $later->id)
        ->assertJsonPath('data.1.pasteis', 1);
});

it('lists who gave their commit pastéis 20 a page', function (): void {
    $commit = Commit::factory()->for($this->user)->create();

    User::factory()->count(21)->create()->each(fn (User $giver) => $commit->pastelGivers()->attach($giver, ['count' => 1]));

    $page = signedApiRequest($this->keyPair, 'GET', route('api-commit-pastel.index', $commit))
        ->assertOk()
        ->assertJsonCount(20, 'data');

    signedApiRequest($this->keyPair, 'GET', route('api-commit-pastel.index', ['commit' => $commit, 'cursor' => $page->json('meta.next_cursor')]))
        ->assertOk()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('meta.next_cursor', null);
});

it('leaves out who gave their commit pastéis across a block in either direction', function (bool $userBlocks): void {
    $commit = Commit::factory()->for($this->user)->create();
    $blocked = User::factory()->create();

    $commit->pastelGivers()->attach($blocked, ['count' => 1]);
    $userBlocks ? $this->user->blocking()->attach($blocked) : $blocked->blocking()->attach($this->user);

    signedApiRequest($this->keyPair, 'GET', route('api-commit-pastel.index', $commit))
        ->assertOk()
        ->assertJsonCount(0, 'data');
})->with([true, false]);

it('lists who gave pastéis to a commit of an organization the user is a member of, whoever posted it', function (): void {
    $organization = Organization::factory()->create();
    $organization->members()->attach($this->user->id, ['role' => OrganizationRole::Member]);
    $commit = Commit::factory()->create(['author_id' => $organization->id]);
    $giver = User::factory()->create();

    $commit->pastelGivers()->attach($giver, ['count' => 2]);

    signedApiRequest($this->keyPair, 'GET', route('api-commit-pastel.index', $commit))
        ->assertOk()
        ->assertJsonPath('data.0.id', $giver->id)
        ->assertJsonPath('data.0.pasteis', 2);
});

it('may not list who gave pastéis to the commit of someone else', function (): void {
    $commit = Commit::factory()->create();

    $commit->pastelGivers()->attach(User::factory()->create(), ['count' => 1]);

    signedApiRequest($this->keyPair, 'GET', route('api-commit-pastel.index', $commit))
        ->assertNotFound();
});

it('rejects listing who gave a commit pastéis without a signature', function (): void {
    $this->getJson(route('api-commit-pastel.index', Commit::factory()->for($this->user)->create()))
        ->assertUnauthorized();
});
