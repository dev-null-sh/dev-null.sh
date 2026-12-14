<?php

declare(strict_types=1);

namespace App\Queries;

use App\Models\Commit;
use App\Models\Profile;
use App\Models\User;
use Illuminate\Support\Collection;

final readonly class LiveFollowingQuery
{
    /**
     * The people the user follows who are live, soonest ending first, so the same people keep their places from one
     * read to the next. Followed ids rather than the following relation, which would send the follow along as each
     * person's pivot.
     *
     * @return Collection<int, User>
     */
    public function get(User $user, int $limit): Collection
    {
        return User::query()
            ->whereIn('users.id', $user->following()->newPivotQuery()->select('followed_id'))
            ->where('users.live_ends_at', '>', now())
            ->whereNotNull('users.live_platform')
            ->whereNotNull('users.live_url')
            ->whereNotIn('users.id', $user->mutedIds())
            ->whereNotIn('users.id', $user->idsAcrossBlocks())
            ->oldest('users.live_ends_at')
            ->oldest('users.id')
            ->limit($limit)
            ->get()
            ->toBase();
    }

    /**
     * The newest commit each of the people posted on their own profile, as a log shows it, never on a guild's board,
     * by their id: one query however many there are, and none for nobody, each read from the top of its author's
     * timeline index.
     *
     * @param  Collection<int, User>  $people
     * @return Collection<string, Commit>
     */
    public function latestCommits(Collection $people): Collection
    {
        $latest = Commit::query()
            ->select('commits.id')
            ->whereColumn('commits.author_id', 'profiles.id')
            ->whereNull('commits.guild_id')
            ->topLevel()
            ->approved()
            ->newestFirst()
            ->limit(1);

        return $people->isEmpty() ? new Collection() : Commit::query()
            ->select(['id', 'author_id', 'body', 'created_at'])
            ->whereIn('id', Profile::query()->whereKey($people->pluck('id'))->select(['latest' => $latest]))
            ->get()
            ->keyBy('author_id')
            ->toBase();
    }
}
