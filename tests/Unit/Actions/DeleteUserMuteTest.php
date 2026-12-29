<?php

declare(strict_types=1);

use App\Actions\DeleteUserMute;
use App\Enums\UserUpdate;
use App\Events\UsersUpdated;
use App\Models\User;
use Illuminate\Support\Facades\Event;

it('may unmute a user', function (): void {
    $user = User::factory()->create();
    $muted = User::factory()->create();

    $user->muting()->attach($muted);

    resolve(DeleteUserMute::class)->handle($user, $muted);

    expect($user->isMuting($muted))->toBeFalse();
});

it('has the user read who they follow is live again, so an unmuted live person joins their rail', function (): void {
    Event::fake([UsersUpdated::class]);
    $user = User::factory()->create();
    $muted = User::factory()->live()->create();
    $user->muting()->attach($muted);

    resolve(DeleteUserMute::class)->handle($user, $muted);

    Event::assertDispatched(UsersUpdated::class, fn (UsersUpdated $event): bool => $event->update === UserUpdate::Live && $event->userIds === [$user->id]);
});
