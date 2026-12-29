<?php

declare(strict_types=1);

namespace App\Queries;

use App\Models\Commit;
use App\Models\Profile;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

final readonly class LiveFollowingQuery
{
    /**
     * The people the user follows who are live, soonest ending first, so the same people keep their places from one
     * read to the next. Followed ids rather than the following relation, which would send the follow along as each
     * person's pivot. Those a page keeps showing come along too while they are still live and followed, after the ones
     * ending soonest when that many others end sooner, so the page reads them again while the next page, handed the same
     * read, still starts with the soonest.
     *
     * @param  list<string>  $kept
     * @return Collection<int, User>
     */
    public function get(User $user, int $limit, array $kept = []): Collection
    {
        return $this->live()
            ->whereIn('users.id', $user->following()->newPivotQuery()->select('followed_id'))
            ->whereNotIn('users.id', $user->mutedIds())
            ->whereNotIn('users.id', $user->idsAcrossBlocks())
            ->when($kept !== [], fn (Builder $query): Builder => $query->orderByRaw('users.id in ('.implode(', ', array_fill(0, count($kept), '?')).') desc', $kept))
            ->oldest('users.live_ends_at')
            ->oldest('users.id')
            ->limit($limit + count($kept))
            ->get()
            ->sortBy([['live_ends_at', 'asc'], ['id', 'asc']])
            ->values()
            ->filter(fn (User $followed, int $index): bool => $index < $limit || in_array($followed->id, $kept, true))
            ->values()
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

    /**
     * Whoever's Orbit Rail may show one of the commits as its author's latest, so it is read again for them when the
     * commit is posted, hidden, deleted or brought back: the followers of each live person who posted one on their own
     * profile, as `latestCommits` reads them, never a reply or a commit on a guild's board. One query however many.
     *
     * @param  iterable<int, Commit>  $commits
     * @return array<int, string>
     */
    public function followersShowing(iterable $commits): array
    {
        $authors = collect($commits)
            ->filter(fn (Commit $commit): bool => $commit->parent_id === null && $commit->guild_id === null)
            ->pluck('author_id')
            ->unique()
            ->values();

        return $authors->isEmpty() ? [] : User::query()
            ->whereIn('users.id', DB::table('follows')->select('follower_id')->whereIn('followed_id', $this->live()->whereKey($authors)->select('users.id')))
            ->get(['id'])
            ->map(fn (User $follower): string => $follower->id)
            ->all();
    }

    /**
     * @return Builder<User>
     */
    private function live(): Builder
    {
        return User::query()
            ->where('users.live_ends_at', '>', now())
            ->whereNotNull('users.live_platform')
            ->whereNotNull('users.live_url');
    }
}
