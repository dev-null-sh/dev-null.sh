<?php

declare(strict_types=1);

namespace App\Actions;

use App\Enums\UserUpdate;
use App\Events\UsersUpdated;
use App\Models\User;

final readonly class UpdateUserLiveNotification
{
    public function handle(User $follower, User $followed, bool $notifyLive): void
    {
        $follower->following()->updateExistingPivot($followed->id, [
            'notify_live' => $notifyLive,
        ]);

        event(new UsersUpdated([$follower->id], UserUpdate::Account));
    }
}
