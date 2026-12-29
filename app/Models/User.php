<?php

declare(strict_types=1);

namespace App\Models;

use App\Actions\CreateTomFriendship;
use App\Actions\CreateWorldReply;
use App\Dto\LiveStream;
use App\Enums\LivePlatform;
use App\Enums\Log;
use App\Enums\RemotesFrom;
use Carbon\CarbonInterface;
use Database\Factories\UserFactory;
use Illuminate\Contracts\Database\Eloquent\Builder as BuilderContract;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\Relations\Relation;
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Support\Facades\DB;
use LogicException;

/**
 * @property-read string $id
 * @property-read string $github_id
 * @property-read string $handle
 * @property-read string $name
 * @property-read string|null $email
 * @property-read string|null $avatar_url
 * @property-read string|null $bio
 * @property-read string|null $location
 * @property-read string|null $website
 * @property-read string|null $company
 * @property-read bool $has_sponsors_listing
 * @property-read int|null $preferred_lane
 * @property-read string|null $lane_color
 * @property-read bool $pasteis_mode
 * @property-read bool $remotes_enabled
 * @property-read RemotesFrom $remotes_from
 * @property-read bool $pull_receipts
 * @property-read bool $push_follows
 * @property-read bool $push_replies
 * @property-read bool $push_mentions
 * @property-read bool $push_direct_remotes
 * @property-read bool $push_org_remotes
 * @property-read int $pasteis_received
 * @property-read int $pasteis_diamond_received
 * @property-read int $pasteis_frosted_received
 * @property-read int $pasteis_given_today
 * @property-read CarbonInterface|null $diamond_pastel_given_at
 * @property-read CarbonInterface|null $pasteis_given_on
 * @property-read string|null $pinned_commit_id
 * @property-read bool|null $automatic_translation
 * @property-read string|null $translation_language
 * @property-read string|null $timezone
 * @property-read bool $show_local_time
 * @property-read LivePlatform|null $live_platform
 * @property-read string|null $live_url
 * @property-read CarbonInterface|null $live_ends_at
 * @property-read Log $log
 * @property-read CarbonInterface|null $onboarded_at
 * @property-read CarbonInterface|null $github_follows_imported_at
 * @property-read CarbonInterface|null $github_organization_follows_imported_at
 * @property-read string|null $remember_token
 * @property-read CarbonInterface|null $github_synced_at
 * @property-read CarbonInterface|null $last_seen_at
 * @property-read CarbonInterface|null $banned_at
 * @property-read CarbonInterface|null $terms_accepted_at
 * @property-read CarbonInterface|null $commit_rules_accepted_at
 * @property-read CarbonInterface|null $emails_unsubscribed_at
 * @property-read CarbonInterface $created_at
 * @property-read CarbonInterface $updated_at
 * @property-read Collection<int, Commit> $commits
 * @property-read Collection<int, Commit> $starredCommits
 * @property-read Collection<int, User> $following
 * @property-read Collection<int, User> $followers
 * @property-read Collection<int, User> $muting
 * @property-read Collection<int, User> $mutedBy
 * @property-read Collection<int, User> $blocking
 * @property-read Collection<int, User> $blockers
 * @property-read Collection<int, Notification> $notifications
 * @property-read Collection<int, SshKey> $sshKeys
 * @property-read Collection<int, PollVote> $pollVotes
 * @property-read Collection<int, Device> $devices
 * @property-read Collection<int, UserTimeout> $timeouts
 * @property-read Ban|null $ban
 * @property-read Profile $profile
 * @property-read int $commits_count
 * @property-read int $timeouts_count
 * @property-read int $following_count
 * @property-read int $followers_count
 */
#[Hidden([
    'profile',
    'github_id',
    'email',
    'remember_token',
    'translation_language',
    'automatic_translation',
    'preferred_lane',
    'lane_color',
    'pasteis_mode',
    'remotes_enabled',
    'pushSubscriptions',
    'remotes_from',
    'pull_receipts',
    'push_follows',
    'push_replies',
    'push_mentions',
    'push_direct_remotes',
    'push_org_remotes',
    'pasteis_received',
    'pasteis_diamond_received',
    'pasteis_frosted_received',
    'diamond_pastel_given_at',
    'pasteis_given_today',
    'pasteis_given_on',
    'pinned_commit_id',
    'log',
    'onboarded_at',
    'github_follows_imported_at',
    'github_organization_follows_imported_at',
    'live_platform',
    'live_url',
    'live_ends_at',
    'last_seen_at',
    'banned_at',
    'commit_rules_accepted_at',
    'terms_accepted_at',
    'emails_unsubscribed_at',
])]
final class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasFactory;

    use HasUuids;

    public const int DAILY_PASTEIS = 10;

    /**
     * The longest a stream can be shown as live, in hours.
     */
    public const int MAX_LIVE_HOURS = 12;

    /**
     * The accounts that never sign in, which product metrics leave out: Tom and @world.
     */
    public const array BOT_GITHUB_IDS = [CreateTomFriendship::GITHUB_ID, CreateWorldReply::GITHUB_ID];

    /**
     * Every user shows their GitHub identity, so their profile comes with them.
     *
     * @var list<string>
     */
    protected $with = ['profile'];

    /**
     * @var array<string, mixed>
     */
    protected $attributes = [
        'log' => Log::Following->value,
        'translation_language' => null,
        'show_local_time' => false,
        'pasteis_mode' => false,
        'remotes_enabled' => true,
        'remotes_from' => RemotesFrom::Following->value,
        'pull_receipts' => true,
        'push_follows' => true,
        'push_replies' => true,
        'push_mentions' => true,
        'push_direct_remotes' => true,
        'push_org_remotes' => true,
        'pasteis_received' => 0,
        'pasteis_diamond_received' => 0,
        'pasteis_frosted_received' => 0,
        'pasteis_given_today' => 0,
        'pasteis_given_on' => null,
        'diamond_pastel_given_at' => null,
        'live_platform' => null,
        'live_url' => null,
        'live_ends_at' => null,
        'last_seen_at' => null,
        'banned_at' => null,
        'commit_rules_accepted_at' => null,
        'terms_accepted_at' => null,
        'emails_unsubscribed_at' => null,
    ];

    /**
     * The bots as a Postgres array, for raw queries that leave them out with `github_id <> all(?::text[])`.
     */
    public static function botGitHubIdsArray(): string
    {
        return '{'.implode(',', self::BOT_GITHUB_IDS).'}';
    }

    /**
     * @return array<string, string>
     */
    public function casts(): array
    {
        return [
            'id' => 'string',
            'github_id' => 'string',
            'email' => 'string',
            'company' => 'string',
            'has_sponsors_listing' => 'boolean',
            'preferred_lane' => 'integer',
            'lane_color' => 'string',
            'pasteis_mode' => 'boolean',
            'remotes_enabled' => 'boolean',
            'remotes_from' => RemotesFrom::class,
            'pull_receipts' => 'boolean',
            'push_follows' => 'boolean',
            'push_replies' => 'boolean',
            'push_mentions' => 'boolean',
            'push_direct_remotes' => 'boolean',
            'push_org_remotes' => 'boolean',
            'pasteis_received' => 'integer',
            'pasteis_diamond_received' => 'integer',
            'pasteis_frosted_received' => 'integer',
            'pasteis_given_today' => 'integer',
            'pasteis_given_on' => 'date',
            'diamond_pastel_given_at' => 'datetime',
            'pinned_commit_id' => 'string',
            'timezone' => 'string',
            'show_local_time' => 'boolean',
            'translation_language' => 'encrypted',
            'automatic_translation' => 'boolean',
            'log' => Log::class,
            'onboarded_at' => 'datetime',
            'github_follows_imported_at' => 'datetime',
            'github_organization_follows_imported_at' => 'datetime',
            'remember_token' => 'string',
            'live_platform' => LivePlatform::class,
            'live_url' => 'string',
            'live_ends_at' => 'datetime',
            'last_seen_at' => 'date',
            'banned_at' => 'datetime',
            'commit_rules_accepted_at' => 'datetime',
            'terms_accepted_at' => 'datetime',
            'emails_unsubscribed_at' => 'datetime',
            'created_at' => 'datetime',
            'updated_at' => 'datetime',
        ];
    }

    /**
     * A user shares their profile's ID, as an organization does.
     *
     * @return BelongsTo<Profile, $this>
     */
    public function profile(): BelongsTo
    {
        return $this->belongsTo(Profile::class, 'id');
    }

    /**
     * Resolves "@handle" URLs through the profile, which holds the handle, whatever its case, like GitHub.
     *
     * @param  Model|BuilderContract|Relation<Model, Model, mixed>  $query
     * @param  mixed  $value
     * @param  string|null  $field
     */
    public function resolveRouteBindingQuery($query, $value, $field = null): BuilderContract
    {
        return $field === 'handle'
            ? parent::resolveRouteBindingQuery($query, Profile::query()->select('id')->where('handle', $value), 'id')
            : parent::resolveRouteBindingQuery($query, $value, $field);
    }

    /**
     * The commits from the user's own profile.
     *
     * @return HasMany<Commit, $this>
     */
    public function commits(): HasMany
    {
        return $this->hasMany(Commit::class, 'author_id');
    }

    /**
     * Ten followers are enough, so the check stops at the tenth instead of counting every follower.
     */
    public function hasGoodReputation(): bool
    {
        return $this->created_at->lt(now()->subHour())
            && $this->commits()->approved()->exists()
            && $this->followers()->skip(9)->exists();
    }

    /**
     * @return HasMany<PollVote, $this>
     */
    public function pollVotes(): HasMany
    {
        return $this->hasMany(PollVote::class);
    }

    /**
     * @return HasMany<SshKey, $this>
     */
    public function sshKeys(): HasMany
    {
        return $this->hasMany(SshKey::class);
    }

    /**
     * @return HasMany<PushSubscription, $this>
     */
    public function pushSubscriptions(): HasMany
    {
        return $this->hasMany(PushSubscription::class);
    }

    /**
     * @return HasMany<Device, $this>
     */
    public function devices(): HasMany
    {
        return $this->hasMany(Device::class);
    }

    /**
     * The org messages that mentioned the user, until they open or clear them.
     *
     * @return BelongsToMany<Message, $this>
     */
    public function mentions(): BelongsToMany
    {
        return $this->belongsToMany(Message::class, 'message_mentions');
    }

    /**
     * Timeouts go by GitHub account, like bans, so they outlive the user and still apply if the same account signs up
     * again.
     *
     * @return HasMany<UserTimeout, $this>
     */
    public function timeouts(): HasMany
    {
        return $this->hasMany(UserTimeout::class, 'github_id', 'github_id');
    }

    /**
     * Ban decisions go by GitHub account, so they outlive the user and apply again after a new signup.
     *
     * @return HasMany<BanEvent, $this>
     */
    public function banEvents(): HasMany
    {
        return $this->hasMany(BanEvent::class, 'github_id', 'github_id');
    }

    /**
     * The timeout the user is in right now, the one that ends last if moderators gave more than one.
     */
    public function activeTimeout(): ?UserTimeout
    {
        return $this->timeouts()->where('ends_at', '>', now())->latest('ends_at')->first();
    }

    /**
     * Bans go by GitHub account, so they outlive the user and still apply if the same account signs up again.
     *
     * @return HasOne<Ban, $this>
     */
    public function ban(): HasOne
    {
        return $this->hasOne(Ban::class, 'github_id', 'github_id');
    }

    /**
     * Read from the user rather than the ban, since it's checked on every request.
     */
    public function isBanned(): bool
    {
        return $this->banned_at !== null;
    }

    /**
     * The organizations the user is a member of, see `Organization::members()`.
     *
     * @return BelongsToMany<Organization, $this>
     */
    public function organizations(): BelongsToMany
    {
        return $this->belongsToMany(Organization::class, 'organization_members', 'user_id', 'organization_id')->withPivot('role')->withTimestamps(updatedAt: false);
    }

    /**
     * The organizations the user follows, see `Organization::followers()`.
     *
     * @return BelongsToMany<Organization, $this>
     */
    public function followedOrganizations(): BelongsToMany
    {
        return $this->belongsToMany(Organization::class, 'organization_follows', 'user_id', 'organization_id')->withTimestamps(updatedAt: false);
    }

    /**
     * @return BelongsToMany<Commit, $this>
     */
    public function starredCommits(): BelongsToMany
    {
        return $this->belongsToMany(Commit::class, 'stars')->withTimestamps();
    }

    public function hasStarred(Commit $commit): bool
    {
        return $this->starredCommits()->whereKey($commit->id)->exists();
    }

    /**
     * @return BelongsToMany<User, $this>
     */
    public function following(): BelongsToMany
    {
        return $this->belongsToMany(self::class, 'follows', 'follower_id', 'followed_id')->withTimestamps();
    }

    /**
     * @return BelongsToMany<User, $this>
     */
    public function followers(): BelongsToMany
    {
        return $this->belongsToMany(self::class, 'follows', 'followed_id', 'follower_id')->withTimestamps();
    }

    /**
     * @return BelongsToMany<User, $this>
     */
    public function muting(): BelongsToMany
    {
        return $this->belongsToMany(self::class, 'mutes', 'muter_id', 'muted_id')->withTimestamps();
    }

    /**
     * @return BelongsToMany<User, $this>
     */
    public function dismissedSuggestions(): BelongsToMany
    {
        return $this->belongsToMany(self::class, 'suggestion_dismissals', 'user_id', 'dismissed_id')->withTimestamps();
    }

    /**
     * @return BelongsToMany<User, $this>
     */
    public function mutedBy(): BelongsToMany
    {
        return $this->belongsToMany(self::class, 'mutes', 'muted_id', 'muter_id')->withTimestamps();
    }

    /**
     * @return BelongsToMany<User, $this>
     */
    public function blocking(): BelongsToMany
    {
        return $this->belongsToMany(self::class, 'blocks', 'blocker_id', 'blocked_id')->withTimestamps();
    }

    /**
     * @return BelongsToMany<User, $this>
     */
    public function blockers(): BelongsToMany
    {
        return $this->belongsToMany(self::class, 'blocks', 'blocked_id', 'blocker_id')->withTimestamps();
    }

    /**
     * @return HasMany<Notification, $this>
     */
    public function notifications(): HasMany
    {
        return $this->hasMany(Notification::class, 'recipient_id');
    }

    /**
     * Users sign in with GitHub, so they have no password.
     */
    public function getAuthPassword(): string
    {
        return '';
    }

    /**
     * Whether they have accepted the terms and privacy policy as they stand now.
     */
    public function hasAcceptedCurrentTerms(): bool
    {
        return $this->terms_accepted_at?->gte(config()->string('legal.terms_version')) ?? false;
    }

    public function isOnboarded(): bool
    {
        return $this->onboarded_at !== null;
    }

    /**
     * The user's private channel, where only they hear what changed for them.
     */
    public function broadcastChannel(): string
    {
        return 'users.'.$this->id;
    }

    public function isAdmin(): bool
    {
        /** @var list<string> $admins */
        $admins = config('app.admins');

        return in_array(mb_strtolower($this->handle), array_map(mb_strtolower(...), $admins), true);
    }

    /**
     * Unlike loadCount(), counts follows on the pivot tables alone: the self-referencing
     * relations would otherwise join the users table for every follow. Commits are
     * counted as the viewer sees them, which is all of them for the user themselves.
     */
    public function loadCounts(?self $viewer = null): self
    {
        return $this->fillCounts($this->commits()->visibleTo($viewer ?? $this)->count());
    }

    /**
     * Counts what anyone may see about the user, so only approved commits.
     */
    public function loadPublicCounts(): self
    {
        return $this->fillCounts($this->commits()->approved()->count());
    }

    /**
     * Changes whenever anything drawn on the profile's link preview image may have changed.
     */
    public function openGraphImageVersion(): string
    {
        return hash('xxh3', (string) json_encode([
            ...$this->openGraphIdentity(),
            $this->bio,
            $this->commits_count,
            $this->following_count,
            $this->followers_count,
        ]));
    }

    /**
     * What every link preview image draws of the user, so saving anything else leaves them cached.
     *
     * @return list<int|string|null>
     */
    public function openGraphIdentity(): array
    {
        return [$this->name, $this->handle, $this->avatar_url, $this->lane()];
    }

    public function mention(): string
    {
        return $this->profile->mention();
    }

    public function nameWithHandle(): string
    {
        return $this->profile->nameWithHandle();
    }

    public function isFollowing(self $user): bool
    {
        return $this->following()->newPivotQuery()->where('followed_id', $user->id)->exists();
    }

    public function isMuting(self $user): bool
    {
        return $this->muting()->newPivotQuery()->where('muted_id', $user->id)->exists();
    }

    public function isBlocking(self $user): bool
    {
        return $this->blocking()->newPivotQuery()->where('blocked_id', $user->id)->exists();
    }

    /**
     * A block works both ways, so either one blocking the other keeps them apart.
     */
    public function hasBlockWith(self $user): bool
    {
        return $this->blockerIdWith($user) !== null;
    }

    /**
     * Whether the user can have a conversation with someone at all: remotes on, someone else, and no block between
     * them. Whether they may push to it right now is the conversation's own business.
     */
    public function canMessage(self $user): bool
    {
        return $this->remotes_enabled && ! $this->is($user) && ! $this->hasBlockWith($user);
    }

    /**
     * Whether a first message from the sender opens the conversation straight away. When it doesn't, it waits
     * fetched for a merge, or can't be sent at all while requests are off. Site admins can always reach anyone with
     * remotes on.
     */
    public function acceptsRemotesFrom(self $sender): bool
    {
        return $sender->isAdmin() || ($this->remotes_from === RemotesFrom::Everyone && config('remotes.everyone')) || $this->isFollowing($sender);
    }

    /**
     * Which of the two blocked the other, if either did.
     */
    public function blockerIdWith(self $user): ?string
    {
        $blockerId = DB::table('blocks')
            ->where(fn (QueryBuilder $query): QueryBuilder => $query->where('blocker_id', $this->id)->where('blocked_id', $user->id))
            ->orWhere(fn (QueryBuilder $query): QueryBuilder => $query->where('blocker_id', $user->id)->where('blocked_id', $this->id))
            ->value('blocker_id');

        return is_string($blockerId) ? $blockerId : null;
    }

    /**
     * The ids of everyone the user blocks or is blocked by, as a subquery.
     */
    public function idsAcrossBlocks(): QueryBuilder
    {
        return $this->blocking()->newPivotQuery()->select('blocked_id')
            ->union($this->blockers()->newPivotQuery()->select('blocker_id'));
    }

    /**
     * The ids of everyone the user mutes, as a subquery.
     */
    public function mutedIds(): QueryBuilder
    {
        return $this->muting()->newPivotQuery()->select('muted_id');
    }

    public function pasteisRemaining(): int
    {
        return self::DAILY_PASTEIS - ($this->pasteis_given_on?->isToday() ? $this->pasteis_given_today : 0);
    }

    /** @return array{diamond_remaining: int, diamond_resets_at: string} */
    public function diamondPasteisAllowance(): array
    {
        $weekStart = now()->startOfWeek(1);

        return [
            'diamond_remaining' => $this->diamondPasteisRemaining($weekStart),
            'diamond_resets_at' => $weekStart->addWeek()->toIso8601ZuluString(),
        ];
    }

    public function diamondPasteisRemaining(?CarbonInterface $weekStart = null): int
    {
        return $this->diamond_pastel_given_at !== null && $this->diamond_pastel_given_at->greaterThanOrEqualTo($weekStart ?? now()->startOfWeek(1)) ? 0 : 1;
    }

    public function lane(): int|string
    {
        return $this->preferredLane() ?? $this->automaticLane();
    }

    public function preferredLane(): int|string|null
    {
        return $this->lane_color ?? $this->preferred_lane;
    }

    /**
     * The same hash of the id the frontend used before lanes could be chosen, so nobody's color changes on its own.
     */
    public function automaticLane(): int
    {
        $hash = 0;

        foreach (mb_str_split($this->id) as $character) {
            $hash = ($hash * 31 + mb_ord($character)) & 0xFFFFFFFF;
        }

        return $hash % 6;
    }

    /**
     * @return array<mixed>
     */
    public function toArray(): array
    {
        return [
            'id' => $this->id,
            'handle' => $this->handle,
            'name' => $this->name,
            'avatar_url' => $this->avatar_url,
            'bio' => $this->bio,
            'location' => $this->location,
            'website' => $this->website,
            ...parent::toArray(),
            'lane' => $this->lane(),
            'has_github_account' => $this->hasGitHubAccount(),
            'live' => $this->liveStream()?->toArray(),
        ];
    }

    /**
     * The stream the user is on until it runs out, which also hides a stream the scheduler has not cleared yet.
     */
    public function liveStream(): ?LiveStream
    {
        return $this->live_ends_at?->isFuture() === true
            ? $this->live_platform?->driver()->stream((string) $this->live_url)
            : null;
    }

    /**
     * Everyone signs in with GitHub except Tom, who was made up and has no GitHub profile to link to.
     */
    public function hasGitHubAccount(): bool
    {
        return $this->github_id !== CreateTomFriendship::GITHUB_ID;
    }

    /**
     * The GitHub identity lives on the profile: it reads through, and only the profile changes it.
     *
     * @param  string  $key
     */
    public function getAttribute($key): mixed
    {
        return in_array($key, Profile::USER_ATTRIBUTES, true) ? $this->profile->getAttribute($key) : parent::getAttribute($key);
    }

    /**
     * @param  string  $key
     */
    public function setAttribute($key, $value): mixed
    {
        throw_if(in_array($key, Profile::USER_ATTRIBUTES, true), LogicException::class, "Update the {$key} of a user on their profile.");

        return parent::setAttribute($key, $value);
    }

    private function fillCounts(int $commits): self
    {
        $counts = [
            'commits_count' => $commits,
            'followers_count' => $this->followers()->newPivotQuery()->count(),
            'following_count' => $this->following()->newPivotQuery()->count() + $this->followedOrganizations()->newPivotQuery()->count(),
        ];

        $this->forceFill($counts)->syncOriginalAttributes(array_keys($counts));

        return $this;
    }
}
