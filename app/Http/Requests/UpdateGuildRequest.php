<?php

declare(strict_types=1);

namespace App\Http\Requests;

use App\Enums\Feature;
use App\Models\Guild;
use App\Models\GuildSubmission;
use App\Models\User;
use App\Rules\FlaggedGuild;
use App\Services\EmojiShortcodes;
use App\Services\Features;
use Closure;
use Illuminate\Auth\Access\Response;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\In;
use Illuminate\Validation\Validator;

final class UpdateGuildRequest extends FormRequest
{
    public const string MODERATOR_REMOVED = 'This member was removed as its moderator.';

    public const string HANDOVER_NEEDS_REVIEW = "These changes need an admin's review first. Save them without handing moderation over.";

    public const string HANDOVER_AWAITS_REVIEW = "Your earlier changes are still waiting for an admin's review. Hand moderation over once they're reviewed.";

    private bool $isFlagged = false;

    public static function moderatorLimitMessage(): string
    {
        return 'This member already moderates '.Guild::MAX_PER_USER.' guilds.';
    }

    /**
     * The rules a guild edit follows, wherever it's made.
     *
     * @return array<string, list<string|In>>
     */
    public static function guildRules(EmojiShortcodes $emoji): array
    {
        return [
            'name' => ['required', 'string', 'max:60'],
            'description' => ['required', 'string', 'max:500'],
            'emoji' => ['required', 'string', Rule::in($emoji->emoji())],
            'images' => ['nullable', 'list', 'max:1'],
            'images.*' => ['required', 'image', 'mimes:jpg,jpeg,png,webp', 'max:2048', 'dimensions:max_width=6000,max_height=6000'],
            'remove_icon' => ['required', 'boolean'],
        ];
    }

    /**
     * Refuses a name that doesn't match the guild's hashtag. An edit that passes is moderated, and the answer says
     * whether the moderation flagged it.
     */
    public static function validateEdit(Validator $validator, FlaggedGuild $flagged, Guild $guild, string $name, string $description, ?UploadedFile $icon): bool
    {
        if (CreateGuildRequest::hashtagOf($name) !== $guild->handle) {
            $validator->errors()->add('name', "Guild display name doesn't match hashtag");

            return false;
        }

        return $flagged->validate($validator, $name."\n\n".$description, $icon);
    }

    public function authorize(Features $features): Response
    {
        $guild = $this->route('guild');
        assert($guild instanceof Guild);

        return $features->available(Feature::Guilds, $this->user()) && $guild->user_id === $this->user()?->id
            ? Response::allow() : Response::denyAsNotFound();
    }

    /** @return array<string, list<string|In>> */
    public function rules(EmojiShortcodes $emoji): array
    {
        return [
            ...self::guildRules($emoji),
            'moderator_id' => ['sometimes', 'string', 'uuid'],
        ];
    }

    /** @return list<Closure(Validator): void> */
    public function after(FlaggedGuild $flagged): array
    {
        return [function (Validator $validator) use ($flagged): void {
            if ($validator->errors()->isNotEmpty()) {
                return;
            }

            $guild = $this->route('guild');
            assert($guild instanceof Guild);
            $this->validateModerator($validator, $guild);

            if ($validator->errors()->isNotEmpty()) {
                return;
            }

            $icon = $this->file('images.0');
            $this->isFlagged = self::validateEdit($validator, $flagged, $guild, $this->string('name')->value(), $this->string('description')->value(), $icon instanceof UploadedFile ? $icon : null);

            // A queued edit is only published while its author moderates the guild, so a handover in the same save would drop it.
            if ($this->isFlagged && $this->handsOverModeration()) {
                if ($this->changes($guild, $icon instanceof UploadedFile)) {
                    $validator->errors()->add('moderator_id', self::HANDOVER_NEEDS_REVIEW);
                }

                $this->isFlagged = false;
            }
        }];
    }

    public function moderator(): ?User
    {
        return $this->filled('moderator_id') ? User::query()->find($this->string('moderator_id')->value()) : null;
    }

    /**
     * Whether the moderation flagged the edit, so it waits for an admin instead of being published.
     */
    public function isFlagged(): bool
    {
        return $this->isFlagged;
    }

    private function handsOverModeration(): bool
    {
        $moderator = $this->moderator();

        return $moderator instanceof User && $moderator->id !== $this->user()?->id;
    }

    /**
     * Whether the save changes anything about the guild itself, rather than only who moderates it.
     */
    private function changes(Guild $guild, bool $hasIcon): bool
    {
        return $hasIcon
            || ($this->boolean('remove_icon') && $guild->icon_path !== null)
            || $this->string('name')->value() !== $guild->name
            || $this->string('description')->value() !== $guild->description
            || $this->string('emoji')->value() !== $guild->emoji;
    }

    /**
     * Moderation can only go to someone who already joined the guild, wasn't removed from moderating it, and has room for
     * another guild. It also waits for an edit the moderator queued for review, which is only published while they still
     * moderate the guild.
     */
    private function validateModerator(Validator $validator, Guild $guild): void
    {
        $moderator = $this->moderator();

        if (! $moderator instanceof User || $moderator->id === $this->user()?->id) {
            if ($this->filled('moderator_id') && ! $moderator instanceof User) {
                $validator->errors()->add('moderator_id', 'Pick a member of this guild.');
            }

            return;
        }

        if (! $guild->members()->whereKey($moderator->id)->exists()) {
            $validator->errors()->add('moderator_id', 'Pick a member of this guild.');
        } elseif (DB::table('guild_moderator_removals')->where('github_id', $moderator->github_id)->where('handle', $guild->handle)->exists()) {
            $validator->errors()->add('moderator_id', self::MODERATOR_REMOVED);
        } elseif (Guild::query()->where('user_id', $moderator->id)->count() >= Guild::MAX_PER_USER) {
            $validator->errors()->add('moderator_id', self::moderatorLimitMessage());
        } elseif (GuildSubmission::query()->where('user_id', $this->user()?->id)->where('handle', $guild->handle)->exists()) {
            $validator->errors()->add('moderator_id', self::HANDOVER_AWAITS_REVIEW);
        }
    }
}
