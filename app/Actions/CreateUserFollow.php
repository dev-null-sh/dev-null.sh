<?php

declare(strict_types=1);

namespace App\Actions;

use App\Enums\UserUpdate;
use App\Events\ProfilesUpdated;
use App\Events\UsersUpdated;
use App\Models\User;
use Illuminate\Support\Facades\DB;

final readonly class CreateUserFollow
{
    public function __construct(private CreateFollowNotification $createFollowNotification)
    {
        //
    }

    /**
     * Inserted unless already there rather than synced, which would read every follow the follower already has.
     */
    public function handle(User $follower, User $followed): void
    {
        DB::transaction(function () use ($follower, $followed): void {
            $follower->following()->newPivotStatement()->insertOrIgnore([
                'follower_id' => $follower->id,
                'followed_id' => $followed->id,
                'notify_live' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            $this->createFollowNotification->handle($follower, $followed);

            event(new UsersUpdated([$follower->id, $followed->id], UserUpdate::Account));
            event(new UsersUpdated([$follower->id], UserUpdate::Relationships));
            event(new UsersUpdated([$follower->id], UserUpdate::Live));
            event(new ProfilesUpdated([$follower->id, $followed->id], changesConnections: true));
        });
    }
}
