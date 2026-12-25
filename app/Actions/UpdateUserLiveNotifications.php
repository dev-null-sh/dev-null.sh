<?php

declare(strict_types=1);

namespace App\Actions;

use App\Enums\NotificationType;
use App\Enums\UserUpdate;
use App\Events\UsersUpdated;
use App\Models\User;

final readonly class UpdateUserLiveNotifications
{
    public function handle(User $user, bool $enabled): void
    {
        $user->update(['live_notifications_enabled' => $enabled]);

        if (! $enabled) {
            $user->notifications()
                ->where('type', NotificationType::LiveStarted)
                ->whereNull('read_at')
                ->update(['read_at' => now()]);
        }

        event(new UsersUpdated([$user->id], UserUpdate::Account));
        event(new UsersUpdated([$user->id], UserUpdate::Notifications));
    }
}
