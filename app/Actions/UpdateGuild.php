<?php

declare(strict_types=1);

namespace App\Actions;

use App\Enums\UserUpdate;
use App\Events\UsersUpdated;
use App\Exceptions\GuildHandoverAwaitsReview;
use App\Exceptions\GuildModeratorLimitReached;
use App\Exceptions\GuildModeratorNotMember;
use App\Exceptions\GuildModeratorPreviouslyRemoved;
use App\Exceptions\GuildModeratorRemoved;
use App\Models\Guild;
use App\Models\GuildSubmission;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;

final readonly class UpdateGuild
{
    public function __construct(private CreateImageFiles $images, private DeleteStoredFiles $deleteFiles, private DeleteGuildSubmission $deleteSubmission, private CreateGuildSubmission $submit)
    {
        //
    }

    /**
     * The icon is an upload, or the path of one already stored, such as a reviewed submission's. A flagged edit waits for
     * review, while a handover, which the moderation doesn't read, happens right away. A new moderator must still be a
     * member who wasn't removed from moderating it, with room for another guild, when the guild is saved, and no earlier
     * edit of the user's may still wait for review; both users' rows are locked before the guild, in the same order every
     * time, so neither can leave, take on more guilds or queue an edit halfway through the handover.
     */
    public function handle(Guild $guild, User $user, string $name, string $description, string $emoji, UploadedFile|string|null $icon, bool $removeIcon, bool $flagged = false, ?User $moderator = null): void
    {
        DB::transaction(function () use ($guild, $user, $name, $description, $emoji, $icon, $removeIcon, $flagged, $moderator): void {
            $handover = $moderator instanceof User && $moderator->id !== $user->id;
            $locked = $handover ? [$user->id, $moderator->id] : [$user->id];
            sort($locked);

            foreach ($locked as $id) {
                User::query()->whereKey($id)->lockForUpdate()->firstOrFail();
            }

            if ($handover && Guild::query()->where('user_id', $moderator->id)->count() >= Guild::MAX_PER_USER) {
                throw new GuildModeratorLimitReached;
            }

            $guild = Guild::query()->whereKey($guild->id)->lockForUpdate()->firstOrFail();

            if ($guild->user_id !== $user->id) {
                throw new GuildModeratorRemoved;
            }

            if ($handover && ! $guild->members()->whereKey($moderator->id)->exists()) {
                throw new GuildModeratorNotMember;
            }

            // Checked again under the guild's lock, which an admin's removal takes too, so a handover validated before it can't undo it.
            if ($handover && DB::table('guild_moderator_removals')->where('github_id', $moderator->github_id)->where('handle', $guild->handle)->exists()) {
                throw new GuildModeratorPreviouslyRemoved;
            }

            // A queued edit is only published while its author moderates the guild, and queueing one locks their row too.
            if ($handover && GuildSubmission::query()->where('user_id', $user->id)->where('handle', $guild->handle)->exists()) {
                throw new GuildHandoverAwaitsReview;
            }

            if ($flagged) {
                assert($icon instanceof UploadedFile || $icon === null);
                $this->submit->handle($user, $guild->handle, $name, $description, $emoji, $icon, $removeIcon);
            } else {
                $path = $guild->icon_path;

                if ($icon !== null || $removeIcon) {
                    $this->deleteFiles->retain($path === null ? [] : [$path]);
                    $path = $icon instanceof UploadedFile ? $this->images->handle([$icon], directory: 'guild-icons')[0]['path'] : $icon;
                }

                $guild->update(['name' => $name, 'description' => $description, 'emoji' => $emoji, 'icon_path' => $path]);
                $submission = GuildSubmission::query()->where('user_id', $user->id)->where('handle', $guild->handle)->first();

                if ($submission instanceof GuildSubmission) {
                    $this->deleteSubmission->handle($submission);
                }
            }

            if ($handover) {
                $guild->update(['user_id' => $moderator->id]);
            }

            if ($flagged && ! $handover) {
                return;
            }

            $viewers = DB::table('guild_preferences')->where('guild_id', $guild->id)->pluck('user_id')->push($user->id);
            event(new UsersUpdated($viewers, UserUpdate::Guilds));

            if ($handover) {
                event(new UsersUpdated($viewers, UserUpdate::Relationships));
            }
        });
    }
}
