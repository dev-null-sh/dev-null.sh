<?php

declare(strict_types=1);

use App\Actions\DeleteUser;
use App\Enums\CommitStatus;
use App\Models\Commit;
use App\Models\Organization;
use App\Models\User;
use App\Services\PageMetadata;

it('omits public metadata for authorless account deletion tombstones', function (CommitStatus $status): void {
    $user = User::factory()->create();
    $root = Commit::factory()->create();
    $reply = Commit::factory()->for($user)->for($root, 'parent')->create(['status' => $status]);
    Commit::factory()->for($reply, 'parent')->create();
    resolve(DeleteUser::class)->handle($user);
    $tombstone = Commit::withTrashed()->findOrFail($reply->id)->loadPublicPreview()->loadCount('stars');

    $metadata = resolve(PageMetadata::class)->commit($tombstone);

    expect($metadata)->toBeNull();
})->with([
    'approved' => [CommitStatus::Approved],
    'pending' => [CommitStatus::Pending],
    'rejected' => [CommitStatus::Rejected],
]);

it('omits public metadata for commits that are not public', function (Closure $state): void {
    $commit = Commit::factory()->create();
    $state($commit);
    $commit->loadPublicPreview()->loadCount('stars');

    $metadata = resolve(PageMetadata::class)->commit($commit);

    expect($metadata)->toBeNull();
})->with([
    'pending' => [fn (Commit $commit): bool => $commit->update(['status' => CommitStatus::Pending])],
    'rejected' => [fn (Commit $commit): bool => $commit->update(['status' => CommitStatus::Rejected])],
    'deleted with author' => [fn (Commit $commit): ?bool => $commit->delete()],
    'authorless' => [fn (Commit $commit): bool => $commit->update(['user_id' => null, 'author_id' => null])],
]);

it('omits an authorless parent from the metadata of a surviving reply', function (): void {
    $user = User::factory()->create();
    $root = Commit::factory()->create();
    $parent = Commit::factory()->for($user)->for($root, 'parent')->create();
    $reply = Commit::factory()->for($parent, 'parent')->create();
    resolve(DeleteUser::class)->handle($user);
    $reply->loadPublicPreview()->loadCount('stars');
    $reply->setRelation('parent', Commit::withTrashed()->findOrFail($parent->id));

    $metadata = resolve(PageMetadata::class)->commit($reply);

    expect($metadata['title'])->toStartWith($reply->user->nameWithHandle().' on /dev/null: “');
    expect($metadata)->toMatchArray([
        'url' => route('commit.show', [$reply->user, $reply]),
        'author' => route('user.show', $reply->user),
    ]);
    expect($metadata['structuredData'])->not->toHaveKey('isPartOf');
});

it('describes a commit from an organization, which has no feed', function (): void {
    $organization = Organization::factory()->create(['handle' => 'laravel', 'name' => 'Laravel']);
    $commit = Commit::factory()->create(['author_id' => $organization->id])->loadPublicPreview()->loadCount('stars');

    $metadata = resolve(PageMetadata::class)->commit($commit);

    expect($metadata['title'])->toStartWith('Laravel (@laravel) on /dev/null: “')
        ->and($metadata['url'])->toBe(route('commit.show', ['profile' => 'laravel', 'commit' => $commit]))
        ->and($metadata)->not->toHaveKey('feed')
        ->and($metadata['structuredData']['author'])->toBe([
            '@type' => 'Organization',
            'name' => 'Laravel',
            'alternateName' => '@laravel',
            'url' => route('user.show', ['user' => 'laravel']),
        ]);
});

it('omits public metadata for unsaved or partial commits', function (Closure $factory): void {
    $commit = $factory()->loadPublicPreview();

    expect(resolve(PageMetadata::class)->commit($commit))->toBeNull()
        ->and($commit->replies_count)->toBe(0)
        ->and($commit->isDirty('replies_count'))->toBeFalse();
})->with([
    'unsaved' => fn (): Commit => Commit::factory()->make(['user_id' => null]),
    'partial' => fn (): Commit => Commit::query()->findOrFail(Commit::factory()->pending()->create()->id, ['id', 'author_id', 'parent_id', 'status', 'deleted_at']),
]);

it('describes an organization from its GitHub profile', function (): void {
    $organization = Organization::factory()->create([
        'handle' => 'laravel',
        'name' => 'Laravel',
        'avatar_url' => 'https://avatars.githubusercontent.com/u/958072',
        'bio' => 'The PHP framework for web artisans.',
        'website' => 'https://laravel.com',
    ]);

    $metadata = resolve(PageMetadata::class)->organization($organization);

    expect($metadata)->toMatchArray([
        'type' => 'profile',
        'title' => 'Laravel (@laravel) on /dev/null',
        'description' => 'The PHP framework for web artisans.',
        'url' => route('user.show', 'laravel'),
        'handle' => 'laravel',
    ])
        ->and($metadata['images'][0]['url'])->toBe(route('user-open-graph-image.show', ['profile' => 'laravel', 'v' => $organization->openGraphImageVersion()]))
        ->and($metadata['structuredData']['mainEntity'])->toMatchArray([
            '@type' => 'Organization',
            'name' => 'Laravel',
            'alternateName' => '@laravel',
            'description' => 'The PHP framework for web artisans.',
            'image' => 'https://avatars.githubusercontent.com/u/958072',
            'sameAs' => ['https://github.com/laravel', 'https://laravel.com'],
        ]);
});

it('describes an organization without a name, description, avatar, or website of its own', function (): void {
    $organization = Organization::factory()->create([
        'handle' => 'laravel',
        'name' => 'laravel',
        'avatar_url' => null,
        'bio' => null,
        'website' => null,
    ]);

    $metadata = resolve(PageMetadata::class)->organization($organization);

    expect($metadata['title'])->toBe('@laravel on /dev/null')
        ->and($metadata['description'])->toBe('Read the commits that mention @laravel on /dev/null, a social network for developers.')
        ->and($metadata['structuredData']['mainEntity'])->not->toHaveKeys(['description', 'image'])
        ->and($metadata['structuredData']['mainEntity']['sameAs'])->toBe(['https://github.com/laravel']);
});

it('keeps a verified Nata Nu//ers score block out of the link preview', function (string $body, string $text): void {
    $commit = Commit::factory()->create(['body' => $body, 'nata_nullers_verified_at' => now()]);
    $commit->loadPublicPreview()->loadCount('stars');

    $metadata = resolve(PageMetadata::class)->commit($commit);

    expect($metadata['title'])->toBe($commit->author->nameWithHandle().' on /dev/null: “'.$text.'”')
        ->and($metadata['description'])->toBe($text);
})->with(function (): array {
    $body = "i got a new high score on Nata Nu//ers: 50\n\n```nata-nullers\nv1.0e8a1c52-6f0b-4d4e-9d36-4d2f6f3d9a10.50.1795999711.QUJD\n```";

    return [
        'with a sentence' => [$body, 'i got a new high score on Nata Nu//ers: 50'],
        'without a sentence' => [mb_trim(mb_substr($body, (int) mb_strpos($body, '```'))), 'A high score of 50 on Nata Nu//ers'],
    ];
});

it('keeps a verified score block out of the structured data text', function (): void {
    $commit = Commit::factory()->create(['body' => "i got a new high score on Nata Nu//ers: 50\n\n```nata-nullers\nv1.0e8a1c52-6f0b-4d4e-9d36-4d2f6f3d9a10.50.1795999711.QUJD\n```", 'nata_nullers_verified_at' => now()]);
    $reply = Commit::factory()->for($commit, 'parent')->create(['body' => "i got a new high score on Nata Nu//ers: 50\n\n```nata-nullers\nv1.0e8a1c52-6f0b-4d4e-9d36-4d2f6f3d9a10.50.1795999711.QUJD\n```", 'nata_nullers_verified_at' => now()]);
    $commit->loadPublicPreview()->loadCount('stars');
    $reply->loadPublicPreview();

    $structuredData = resolve(PageMetadata::class)->commit($commit, [$reply])['structuredData'];

    expect($structuredData['text'])->toBe('i got a new high score on Nata Nu//ers: 50')
        ->and($structuredData['comment'][0]['text'])->toBe('i got a new high score on Nata Nu//ers: 50');
});

it('keeps the score block in the link preview of an unverified commit', function (): void {
    $commit = Commit::factory()->create(['body' => "i got a new high score on Nata Nu//ers: 50\n\n```nata-nullers\nv1.0e8a1c52-6f0b-4d4e-9d36-4d2f6f3d9a10.50.1795999711.QUJD\n```"]);
    $commit->loadPublicPreview()->loadCount('stars');

    expect(resolve(PageMetadata::class)->commit($commit)['description'])->toContain('```nata-nullers');
});
