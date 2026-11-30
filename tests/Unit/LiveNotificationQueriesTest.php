<?php

declare(strict_types=1);

use App\Actions\UpdateUserLiveNotifications;
use App\Enums\NotificationType;
use App\Models\Notification;
use App\Models\User;
use App\Queries\NotificationGroupsQuery;

it('gives a factory live notification the production key', function (): void {
    $recipient = User::factory()->create();
    $streamer = User::factory()->create();
    $endsAt = now()->addHours(3);

    $notification = Notification::factory()->for($recipient, 'recipient')->liveStarted($streamer, $endsAt)->create();

    expect($notification->type)->toBe(NotificationType::LiveStarted)
        ->and($notification->key)->toStartWith('live_started:'.$streamer->id.':'.$endsAt->getTimestamp().':')
        ->and(Notification::query()->whereKey($notification->id)->relevant()->exists())->toBeTrue();
});

it('hides live notifications on read when the actor is muted or across a block', function (string $silence): void {
    $recipient = User::factory()->create();
    $streamer = User::factory()->create();
    $notification = Notification::factory()->for($recipient, 'recipient')->liveStarted($streamer)->create();

    match ($silence) {
        'muted' => $recipient->muting()->attach($streamer),
        'recipient blocked' => $recipient->blocking()->attach($streamer),
        'actor blocked' => $streamer->blocking()->attach($recipient),
    };

    expect(Notification::query()->whereKey($notification->id)->relevant()->exists())->toBeFalse();
})->with(['muted', 'recipient blocked', 'actor blocked']);

it('marks live notifications read but keeps their per-follow settings when alerts are switched off', function (): void {
    $recipient = User::factory()->create();
    $streamer = User::factory()->create();
    $other = Notification::factory()->for($recipient, 'recipient')->create();
    $live = Notification::factory()->for($recipient, 'recipient')->liveStarted($streamer)->create();

    resolve(UpdateUserLiveNotifications::class)->handle($recipient, false);

    expect(Notification::query()->whereKey($live->id)->relevant()->exists())->toBeFalse()
        ->and($live->fresh()->read_at)->not->toBeNull()
        ->and(Notification::query()->whereKey($other->id)->relevant()->exists())->toBeTrue()
        ->and($other->fresh()->read_at)->toBeNull();

    resolve(UpdateUserLiveNotifications::class)->handle($recipient, true);

    expect(Notification::query()->whereKey($live->id)->relevant()->exists())->toBeTrue()
        ->and($live->fresh()->read_at)->not->toBeNull();
});

it('groups each live notification on its own topic', function (): void {
    $recipient = User::factory()->create();
    $streamer = User::factory()->create();

    Notification::factory()->for($recipient, 'recipient')->liveStarted($streamer, now()->addHours(2))->create(['created_at' => now()->subMinutes(10)]);
    Notification::factory()->for($recipient, 'recipient')->liveStarted($streamer, now()->addHours(3))->create();
    Notification::factory()->for($recipient, 'recipient')->create();

    expect(resolve(NotificationGroupsQuery::class)->events($recipient)->where('group_rank', 1)->count())->toBe(3);
});
