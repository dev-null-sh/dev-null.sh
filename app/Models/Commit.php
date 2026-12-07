<?php

declare(strict_types=1);

namespace App\Models;

use App\Dto\NataNullersScore;
use App\Enums\CommitStatus;
use App\Queries\CommitBuilder;
use App\Services\CommitBodies;
use App\Services\Mentions;
use Carbon\CarbonInterface;
use Database\Factories\CommitFactory;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Attributes\UseEloquentBuilder;
use Illuminate\Database\Eloquent\Casts\AsVector;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * @property-read string $id
 * @property-read string|null $user_id
 * @property-read string|null $author_id
 * @property-read string|null $guild_id
 * @property-read Guild|null $guild
 * @property-read string|null $parent_id
 * @property-read string|null $root_id
 * @property-read float $hot_score
 * @property-read string $body
 * @property-read array<string, string>|null $mentions
 * @property-read array<string, string>|null $organization_mentions
 * @property-read CommitStatus $status
 * @property-read string|null $link_preview_id
 * @property-read string|null $quoted_commit_id
 * @property-read CommitStatus|null $ai_decision
 * @property-read list<string>|null $ai_categories
 * @property-read list<float>|null $embedding
 * @property-read CarbonInterface|null $headlines_classified_at
 * @property-read CarbonInterface|null $nata_nullers_verified_at
 * @property-read CarbonInterface $created_at
 * @property-read CarbonInterface $updated_at
 * @property-read CarbonInterface|null $deleted_at
 * @property-read int $stars_count
 * @property-read int $pasteis_count
 * @property-read bool $starred
 * @property-read User|null $user
 * @property-read Profile|null $author
 * @property-read Collection<int, User> $stars
 * @property-read Collection<int, User> $pastelGivers
 * @property-read Commit|null $parent
 * @property-read Collection<int, Commit> $replies
 * @property-read int $replies_count
 * @property-read int|null $repliers_count
 * @property-read string|null $continuation_id
 * @property-read LinkPreview|null $linkPreview
 * @property-read Poll|null $poll
 * @property-read Commit|null $quotedCommit
 * @property-read Collection<int, Commit> $quotes
 * @property-read Collection<int, CommitImage> $images
 * @property-read Collection<int, Headline> $headlines
 */
#[Hidden([
    'user',
    'user_id',
    'author_id',
    'guild_id',
    'guild',
    'ai_decision',
    'ai_categories',
    'embedding',
    'headlines_classified_at',
    'nata_nullers_verified_at',
])]
#[UseEloquentBuilder(CommitBuilder::class)]
final class Commit extends Model
{
    /** @use HasFactory<CommitFactory> */
    use HasFactory;

    use HasUuids;
    use SoftDeletes;

    public const int RESTORABLE_SECONDS = 30;

    /**
     * Moderation retries a failed check twice, the last time ten minutes later, so a pending commit older than this has
     * been through every attempt.
     */
    public const int CHECKING_MINUTES = 15;

    public const int MIN_BODY_LENGTH = 1;

    public const int MAX_BODY_LENGTH = 4000;

    /**
     * Lists show a longer body folded to its first characters and lines, the rest one click away.
     */
    public const int PREVIEW_LENGTH = 280;

    public const int PREVIEW_LINES = 8;

    /**
     * @var array<string, mixed>
     */
    protected $attributes = [
        'pasteis_count' => 0,
    ];

    /**
     * @var array{body_segments: list<array<string, string|null>>, preview_segments: list<array<string, string|null>>|null}|null
     */
    private ?array $segments = null;

    /** @return BelongsTo<Guild, $this> */
    public function guild(): BelongsTo
    {
        return $this->belongsTo(Guild::class);
    }

    /**
     * @return array<string, string>
     */
    public function casts(): array
    {
        return [
            'id' => 'string',
            'user_id' => 'string',
            'author_id' => 'string',
            'parent_id' => 'string',
            'root_id' => 'string',
            'hot_score' => 'float',
            'pasteis_count' => 'integer',
            'body' => 'string',
            'mentions' => 'array',
            'organization_mentions' => 'array',
            'status' => CommitStatus::class,
            'link_preview_id' => 'string',
            'quoted_commit_id' => 'string',
            'ai_decision' => CommitStatus::class,
            'ai_categories' => 'array',
            'embedding' => AsVector::class,
            'headlines_classified_at' => 'datetime',
            'nata_nullers_verified_at' => 'datetime',
            'created_at' => 'datetime',
            'updated_at' => 'datetime',
            'deleted_at' => 'datetime',
        ];
    }

    /**
     * A deleted commit only ever leaves a tombstone behind: never its author or body. Otherwise, the body also comes split
     * into segments, for rendering, and whether it is still being checked, so its author knows how long it might stay
     * pending.
     *
     * @return array<mixed>
     */
    public function toArray(): array
    {
        if ($this->trashed()) {
            $keys = ['id', 'parent_id', 'deleted_at', 'replies_count'];

            return array_intersect_key($this->attributesToArray(), array_flip($keys));
        }

        if ($this->segments === null || $this->isDirty('body')) {
            $this->segments = resolve(CommitBodies::class)->segments($this->body);
        }

        $segments = $this->segments;
        $score = $this->nataNullersScore();

        // A verified score is drawn as a card, which is short enough never to need a preview.
        if ($score instanceof NataNullersScore) {
            $segments = [
                'body_segments' => NataNullersScore::markBlock($segments['body_segments'], $score->score),
                'preview_segments' => null,
            ];
        }

        return [...parent::toArray(), ...$segments, 'is_checking' => $this->isBeingChecked()];
    }

    /**
     * The score the app signed for this commit, once its signature has been checked. Read from the body each time, so a
     * body that has since been cleared no longer shows one.
     */
    public function nataNullersScore(): ?NataNullersScore
    {
        return $this->nata_nullers_verified_at === null ? null : NataNullersScore::fromBody($this->body);
    }

    /**
     * The body as link previews show it: a verified score's block is gibberish, so only its sentence is kept, or a
     * line about the score when the sentence is gone.
     */
    public function previewBody(): string
    {
        $score = $this->nataNullersScore();

        if (! $score instanceof NataNullersScore) {
            return $this->body;
        }

        return NataNullersScore::withoutBlock($this->body) ?: 'A high score of '.number_format($score->score).' on Nata Nu//ers';
    }

    /**
     * The user who posted the commit, whom moderation holds to account.
     *
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /**
     * The profile the commit is from, which everyone sees, with the user or the organization it is.
     *
     * @return BelongsTo<Profile, $this>
     */
    public function author(): BelongsTo
    {
        return $this->belongsTo(Profile::class)->with(['user', 'organization']);
    }

    /**
     * @return BelongsToMany<User, $this>
     */
    public function stars(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'stars')->withTimestamps();
    }

    /**
     * Who gave the commit pastéis, with how many each gave as the pivot's count.
     *
     * @return BelongsToMany<User, $this>
     */
    public function pastelGivers(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'commit_pasteis')->withPivot('count')->withTimestamps();
    }

    /**
     * @return BelongsToMany<Headline, $this>
     */
    public function headlines(): BelongsToMany
    {
        return $this->belongsToMany(Headline::class)->withTimestamps(updatedAt: false);
    }

    /**
     * The handles it mentions that aren't a user's, which may be GitHub organizations'.
     *
     * @return list<string>
     */
    public function mentionedNonUsers(): array
    {
        return array_values(array_diff(resolve(Mentions::class)->handles($this->body), array_keys($this->mentions ?? [])));
    }

    public function isAddressedTo(User $user): bool
    {
        $explicitMentions = array_intersect_key($this->mentions ?? [], array_flip(resolve(Mentions::class)->handles($this->body)));

        return in_array($user->id, $explicitMentions, true) || $this->parent?->author_id === $user->id;
    }

    /**
     * A commit is its author's own: a person's, or each member's of the organization it is from.
     */
    public function isOwnedBy(User $user): bool
    {
        return $this->author_id !== null && ($this->author_id === $user->id || $user->organizations()->whereKey($this->author_id)->exists());
    }

    /**
     * Shows who posted an organization's commit, which only moderators see, so they can time out or ban that account. Null
     * once it is deleted. A person's own commit has no poster apart from its author.
     */
    public function withPoster(): self
    {
        return $this->author_id === $this->user_id ? $this : $this->setRelation('poster', $this->user);
    }

    /**
     * Approved commits are visible to everyone but people across a block with their author, which an organization never
     * is. Whoever posted a commit can also see it, and the members of the organization it is from.
     */
    public function isVisibleTo(?User $user): bool
    {
        if ($user instanceof User && $this->user_id === $user->id) {
            return true;
        }

        if ($this->status !== CommitStatus::Approved) {
            return $user instanceof User && $this->isOwnedBy($user);
        }

        $author = $this->author?->user;

        return ! $user instanceof User || ! $author instanceof User || ! $user->hasBlockWith($author);
    }

    /**
     * A pending commit is being checked until its moderation job leaves an AI decision behind. After that, or once every
     * attempt has had its chance, it simply waits for a moderator.
     */
    public function isBeingChecked(): bool
    {
        return $this->status === CommitStatus::Pending
            && $this->ai_decision === null
            && $this->created_at->greaterThan(now()->subMinutes(self::CHECKING_MINUTES));
    }

    /**
     * A deleted commit comes back within seconds, unless its author has gone since: a deleted account takes its own
     * commits' authors with it, and an organization GitHub no longer has its own. Whoever posted an organization's
     * commit may have gone, while its members still can bring it back.
     */
    public function isRestorable(): bool
    {
        return $this->author_id !== null && $this->deleted_at !== null && now()->lessThan($this->deleted_at->copy()->addSeconds(self::RESTORABLE_SECONDS));
    }

    /**
     * @return BelongsTo<Commit, $this>
     */
    public function parent(): BelongsTo
    {
        return $this->belongsTo(self::class, 'parent_id');
    }

    /**
     * The top-level commit that started the thread the commit belongs to, which is the commit itself when it is top-level.
     */
    public function threadRootId(): string
    {
        return $this->root_id ?? $this->id;
    }

    /**
     * @return HasMany<Commit, $this>
     */
    public function replies(): HasMany
    {
        return $this->hasMany(self::class, 'parent_id');
    }

    /**
     * @return BelongsTo<LinkPreview, $this>
     */
    public function linkPreview(): BelongsTo
    {
        return $this->belongsTo(LinkPreview::class);
    }

    /**
     * @return HasOne<Poll, $this>
     */
    public function poll(): HasOne
    {
        return $this->hasOne(Poll::class);
    }

    /**
     * @return BelongsTo<Commit, $this>
     */
    public function quotedCommit(): BelongsTo
    {
        return $this->belongsTo(self::class, 'quoted_commit_id');
    }

    public function headlineBody(): string
    {
        $quoted = $this->quotedCommit;

        if ($quoted === null || $quoted->trashed() || $quoted->status !== CommitStatus::Approved || $quoted->body === '') {
            return $this->body;
        }

        return json_encode(['post' => $this->body, 'quoted_post' => $quoted->body], JSON_THROW_ON_ERROR);
    }

    /**
     * @return HasMany<Commit, $this>
     */
    public function quotes(): HasMany
    {
        return $this->hasMany(self::class, 'quoted_commit_id');
    }

    /**
     * @return HasMany<CommitImage, $this>
     */
    public function images(): HasMany
    {
        return $this->hasMany(CommitImage::class)->orderBy('position');
    }

    /**
     * Images follow the commit's visibility, and moderators see them to review the commit.
     */
    public function imagesAreVisibleTo(?User $user): bool
    {
        if ($this->trashed()) {
            return false;
        }

        if ($this->status === CommitStatus::Approved) {
            return true;
        }

        return $user instanceof User && ($this->user_id === $user->id || $user->isAdmin() || $this->isOwnedBy($user));
    }

    /**
     * Loads what anyone may see around the commit: its author, its approved replies, and its parent only when approved.
     */
    public function loadPublicPreview(): self
    {
        $this->forceFill([
            'replies_count' => self::query()->withTrashed()->withVisibleReplyCount(null)
                ->whereKey($this->getAttributeFromArray($this->getKeyName()))->first()->replies_count ?? 0,
        ])->syncOriginalAttribute('replies_count');

        return $this->load(['author', 'parent' => fn (BelongsTo $query): BelongsTo => $query->where('status', CommitStatus::Approved)->with('author')]);
    }

    /**
     * Changes whenever anything drawn on the commit's link preview image may have changed.
     */
    public function openGraphImageVersion(): string
    {
        $drawn = [
            $this->body,
            $this->replies_count,
            [$this->author?->name, $this->author?->handle, $this->author?->avatar_url, $this->author?->owner()?->lane()],
            $this->parent?->author?->handle,
        ];

        // Only appended for a score card, so every other commit keeps the version its image was cached under.
        if (($score = $this->nataNullersScore()) instanceof NataNullersScore) {
            $drawn[] = $score->score;
        }

        return hash('xxh3', (string) json_encode($drawn));
    }
}
