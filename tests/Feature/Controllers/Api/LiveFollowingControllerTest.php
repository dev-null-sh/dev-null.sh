<?php

declare(strict_types=1);

use App\Enums\LivePlatform;
use App\Models\User;

it('lists followed people who are live without exposing their private fields', function (): void {
    $user = User::factory()->create();
    $live = User::factory()->create(['live_platform' => LivePlatform::Twitch, 'live_url' => 'https://www.twitch.tv/octocat', 'live_ends_at' => now()->addHour()]);
    $expired = User::factory()->create(['live_platform' => LivePlatform::Twitch, 'live_url' => 'https://www.twitch.tv/expired', 'live_ends_at' => now()->subMinute()]);
    $user->following()->attach([$live->id, $expired->id]);

    signedApiRequest(apiKeyPairFor($user), 'GET', route('api-live-following.index'))->assertOk()
        ->assertJsonPath('data.*.id', [$live->id])
        ->assertJsonPath('data.0.live.url', 'https://www.twitch.tv/octocat')
        ->assertJsonMissingPath('data.0.email');
});

it('lists the three people whose streams end soonest', function (): void {
    $user = User::factory()->create();
    $later = User::factory()->live(until: now()->addHours(3))->create();
    $sooner = User::factory()->live(until: now()->addHour())->count(3)->create()->sortBy('id')->values();
    $user->following()->attach([$later->id, ...$sooner->modelKeys()]);

    signedApiRequest(apiKeyPairFor($user), 'GET', route('api-live-following.index'))->assertOk()
        ->assertJsonPath('data.*.id', $sooner->modelKeys())
        ->assertJsonMissingPath('data.0.live.embed');
});

it('leaves out the people the user mutes, blocks or is blocked by, and followers the user does not follow back', function (): void {
    $user = User::factory()->create();
    [$live, $muted, $blocked, $blocker, $follower] = User::factory()->live()->count(5)->create()->all();
    $user->following()->attach([$live->id, $muted->id, $blocked->id, $blocker->id]);
    $user->muting()->attach($muted);
    $user->blocking()->attach($blocked);
    $blocker->blocking()->attach($user);
    $follower->following()->attach($user);

    signedApiRequest(apiKeyPairFor($user), 'GET', route('api-live-following.index'))->assertOk()
        ->assertJsonPath('data.*.id', [$live->id]);
});

it('lists nobody when the user follows nobody', function (): void {
    User::factory()->live()->create();

    signedApiRequest(apiKeyPairFor(User::factory()->create()), 'GET', route('api-live-following.index'))->assertOk()
        ->assertJsonPath('data', []);
});
