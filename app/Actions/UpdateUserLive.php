<?php

declare(strict_types=1);

namespace App\Actions;

use App\Dto\LiveStream;
use App\Enums\LivePlatform;
use App\Enums\NotificationType;
use App\Enums\UserUpdate;
use App\Events\ProfilesUpdated;
use App\Events\UsersUpdated;
use App\Models\Notification;
use App\Models\User;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final readonly class UpdateUserLive
{
    public function handle(User $user, LivePlatform $platform, string $url, int $hours): void
    {
        DB::transaction(function () use ($user, $platform, $url, $hours): void {
            // Two go-live requests at once must not each fan out, so the previous stream is read from the locked row.
            $locked = User::query()->whereKey($user->id)->lockForUpdate()->firstOrFail();
            $wasLive = $locked->liveStream() instanceof LiveStream;
            $endsAt = now()->addHours($hours);

            // Update the caller's model as before, so controllers answer with the stream they just saved, but only
            // after the lock has decided whether this is a new stream.
            $user->update([
                'live_platform' => $platform,
                'live_url' => $platform->driver()->stream($url)->url,
                'live_ends_at' => $endsAt,
            ]);

            event(new ProfilesUpdated([$user->id], changesLive: true));
            event(new UsersUpdated([$user->id], UserUpdate::Account));
            event(new UsersUpdated($user->followers()->pluck('users.id'), UserUpdate::Live));

            if (! $wasLive) {
                $this->notifyFollowers($user, $endsAt);
            }
        });
    }

    private function notifyFollowers(User $user, CarbonInterface $endsAt): void
    {
        $followerIds = $user->followers()
            ->wherePivot('notify_live', true)
            ->where('users.live_notifications_enabled', true)
            ->whereNotIn('users.id', $user->mutedBy()->newPivotQuery()->select('muter_id'))
            ->whereNotIn('users.id', $user->idsAcrossBlocks())
            ->pluck('users.id')
            ->map(fn (mixed $id): string => is_scalar($id) ? (string) $id : '')
            ->values()
            ->all();

        if ($followerIds === []) {
            return;
        }

        $now = now();
        // One key per start; the unique index then dedupes only repeated inserts for that same start.
        $key = 'live_started:'.$user->id.':'.$endsAt->getTimestamp().':'.Str::uuid7()->toString();

        $notifications = array_map(fn (string $followerId): array => [
            'id' => Str::uuid7()->toString(),
            'recipient_id' => $followerId,
            'actor_id' => $user->id,
            'type' => NotificationType::LiveStarted->value,
            'commit_id' => null,
            'key' => $key,
            'created_at' => $now,
            'updated_at' => $now,
        ], $followerIds);

        foreach (array_chunk($notifications, 500) as $chunk) {
            Notification::query()->insertOrIgnore($chunk);
        }

        event(new UsersUpdated($followerIds, UserUpdate::Notifications));
    }
}
