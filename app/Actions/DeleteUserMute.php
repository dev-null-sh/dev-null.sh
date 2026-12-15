<?php

declare(strict_types=1);

namespace App\Actions;

use App\Enums\UserUpdate;
use App\Events\UsersUpdated;
use App\Models\User;

final readonly class DeleteUserMute
{
    public function handle(User $user, User $muted): void
    {
        $user->muting()->detach($muted->id);

        event(new UsersUpdated([$user->id], UserUpdate::Notifications));
        event(new UsersUpdated([$user->id], UserUpdate::Account));
        event(new UsersUpdated([$user->id], UserUpdate::Relationships));
        // Only unmuting reads who is live again: a live person unmuted joins the Orbit Rail, while one muted keeps their
        // place until the next page, as everyone the rail showed does.
        event(new UsersUpdated([$user->id], UserUpdate::Live));
    }
}
