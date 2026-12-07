<?php

declare(strict_types=1);

use App\Actions\CreateExport;
use App\Actions\DeleteUserLive;
use App\Actions\UpdateUserLive;
use App\Enums\LivePlatform;
use App\Enums\NotificationType;
use App\Events\ProfilesUpdated;
use App\Events\UsersUpdated;
use App\Http\Middleware\HandleInertiaRequests;
use App\Models\Notification;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Event;

beforeEach(function (): void {
    Event::fake([UsersUpdated::class, ProfilesUpdated::class]);
});

it('fans out once when a stream starts, even when two go-live requests race', function (): void {
    $this->freezeTime();
    $streamer = User::factory()->create();
    $follower = User::factory()->create();
    $follower->following()->attach($streamer);

    resolve(UpdateUserLive::class)->handle($streamer, LivePlatform::Twitch, 'https://www.twitch.tv/octocat', 2);

    // The same stale model is still live in the database: a second request must not notify again.
    resolve(UpdateUserLive::class)->handle($streamer, LivePlatform::Twitch, 'https://www.twitch.tv/octocat', 3);

    expect($follower->notifications()->where('type', NotificationType::LiveStarted)->count())->toBe(1)
        ->and($follower->notifications()->sole()->key)->toStartWith('live_started:'.$streamer->id.':'.now()->addHours(2)->getTimestamp());
});

it('keeps both alerts when two separate streams end in the same second', function (): void {
    $this->freezeTime();
    $streamer = User::factory()->create();
    $follower = User::factory()->create();
    $follower->following()->attach($streamer);

    resolve(UpdateUserLive::class)->handle($streamer, LivePlatform::Twitch, 'https://www.twitch.tv/octocat', 2);
    resolve(DeleteUserLive::class)->handle($streamer->refresh());

    $this->travel(1)->hour();
    resolve(UpdateUserLive::class)->handle($streamer->refresh(), LivePlatform::Twitch, 'https://www.twitch.tv/octocat', 1);

    $keys = $follower->notifications()->where('type', NotificationType::LiveStarted)->pluck('key')->all();

    expect($keys)->toHaveCount(2)
        ->and($keys[0])->not->toBe($keys[1]);
});

it('only tells followers who still want to hear about this stream', function (): void {
    $streamer = User::factory()->create();
    $watching = User::factory()->create();
    $optedOut = User::factory()->create();
    $muted = User::factory()->create();
    $blocked = User::factory()->create();
    $blocking = User::factory()->create();
    $turnedOff = User::factory()->create(['live_notifications_enabled' => false]);

    $watching->following()->attach($streamer);
    $optedOut->following()->attach($streamer, ['notify_live' => false]);
    $muted->following()->attach($streamer);
    $muted->muting()->attach($streamer);
    $blocked->following()->attach($streamer);
    $streamer->blocking()->attach($blocked);
    $blocking->following()->attach($streamer);
    $blocking->blocking()->attach($streamer);
    $turnedOff->following()->attach($streamer);

    resolve(UpdateUserLive::class)->handle($streamer, LivePlatform::Twitch, 'https://www.twitch.tv/octocat', 2);

    expect(Notification::query()->where('type', NotificationType::LiveStarted)->pluck('recipient_id')->all())
        ->toEqualCanonicalizing([$watching->id]);
});

it('keeps every per-profile switch while the account-wide switch is off', function (): void {
    $streamer = User::factory()->create();
    $follower = User::factory()->create();
    $on = User::factory()->create();
    $off = User::factory()->create();

    $follower->following()->attach($streamer);
    $follower->following()->attach($on);
    $follower->following()->attach($off, ['notify_live' => false]);

    $this->actingAs($follower)
        ->put(route('user-live-notifications.update'), ['enabled' => false])
        ->assertRedirect();

    expect($follower->refresh()->live_notifications_enabled)->toBeFalse()
        ->and($follower->isNotifyingLive($on))->toBeTrue()
        ->and($follower->isNotifyingLive($off))->toBeFalse();

    resolve(UpdateUserLive::class)->handle($streamer, LivePlatform::Twitch, 'https://www.twitch.tv/octocat', 2);
    $streamer->refresh();
    resolve(DeleteUserLive::class)->handle($streamer);

    expect(Notification::query()->where('type', NotificationType::LiveStarted)->exists())->toBeFalse();

    $this->actingAs($follower)
        ->put(route('user-live-notifications.update'), ['enabled' => true])
        ->assertRedirect();

    expect($follower->refresh()->live_notifications_enabled)->toBeTrue()
        ->and($follower->isNotifyingLive($on))->toBeTrue()
        ->and($follower->isNotifyingLive($off))->toBeFalse();

    $this->travel(1)->hour();
    resolve(UpdateUserLive::class)->handle($streamer, LivePlatform::Twitch, 'https://www.twitch.tv/octocat', 2);

    expect(Notification::query()->where('type', NotificationType::LiveStarted)->whereNull('read_at')->count())->toBe(1);
});

it("exports each follow's live alert choice without touching other relationships", function (): void {
    $follower = User::factory()->create();
    $wanted = User::factory()->create();
    $silenced = User::factory()->create();

    $follower->following()->attach($wanted);
    $follower->following()->attach($silenced, ['notify_live' => false]);
    $follower->muting()->attach($silenced);

    $export = resolve(CreateExport::class)->handle($follower);

    expect(iterator_to_array($export['following']))
        ->toEqualCanonicalizing([
            ['handle' => $wanted->handle, 'notify_live' => true],
            ['handle' => $silenced->handle, 'notify_live' => false],
        ])
        ->and(iterator_to_array($export['muting']))->toBe([['handle' => $silenced->handle]]);
});

it('only lets a follower change their own live alert for another developer', function (): void {
    $follower = User::factory()->create();
    $followed = User::factory()->create();
    $stranger = User::factory()->create();

    $follower->following()->attach($followed);

    $this->actingAs($follower)->post(route('user-live-notification.store', $followed))->assertRedirect();
    $this->actingAs($follower)->delete(route('user-live-notification.destroy', $followed))->assertRedirect();

    expect($follower->isFollowing($followed))->toBeTrue()
        ->and($follower->isNotifyingLive($followed))->toBeFalse();

    $this->actingAs($follower)->postJson(route('user-live-notification.store', $stranger))->assertForbidden();
    $this->actingAs($follower)->deleteJson(route('user-live-notification.destroy', $stranger))->assertForbidden();
    $this->actingAs($follower)->postJson(route('user-live-notification.store', $follower))->assertForbidden();

    expect($follower->isNotifyingLive($stranger))->toBeFalse()
        ->and($follower->isNotifyingLive($follower))->toBeFalse();
});

it('shares the newest live notification id, including once read, but not a silenced one', function (): void {
    $recipient = User::factory()->create();
    $streamer = User::factory()->create();
    $endsAt = now()->addHours(2);
    $createdAt = now()->subMinute();

    Notification::factory()->for($recipient, 'recipient')->liveStarted($streamer, $endsAt)->create([
        'id' => '00000000-0000-7000-8000-000000000001',
        'created_at' => $createdAt,
        'updated_at' => $createdAt,
    ]);
    $newest = Notification::factory()->for($recipient, 'recipient')->liveStarted($streamer, $endsAt->addHour())->read()->create([
        'id' => '00000000-0000-7000-8000-000000000002',
        'created_at' => $createdAt,
        'updated_at' => $createdAt,
    ]);

    $request = Request::create('/', 'GET');
    $request->setUserResolver(fn (): User => $recipient);

    $latest = new HandleInertiaRequests()->share($request)['auth']['latestLiveNotificationId'];

    expect($latest())->toBe($newest->id);

    $recipient->muting()->attach($streamer);

    expect($latest())->toBeNull();
});
