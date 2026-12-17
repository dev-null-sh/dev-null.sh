<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Http\Requests\CreateCommitPreviewRequest;
use App\Http\Resources\ShownGuildMentions;
use App\Queries\MentionedOrganizationsQuery;
use App\Queries\MentionedUsersQuery;
use App\Services\EmojiShortcodes;
use App\Services\ImageReferences;
use Illuminate\Http\JsonResponse;

final readonly class CommitPreviewController
{
    /**
     * Highlighting and finding who a mention points to run on the server only, so the composer asks here to preview a
     * draft with code blocks or mentions.
     */
    public function store(
        CreateCommitPreviewRequest $request,
        EmojiShortcodes $emojiShortcodes,
        ImageReferences $imageReferences,
        MentionedUsersQuery $mentionedUsers,
        MentionedOrganizationsQuery $mentionedOrganizations,
    ): JsonResponse {
        $body = $request->string('body')->value();
        $mentions = $mentionedUsers->get($body);
        $expanded = $emojiShortcodes->replace($body);

        return response()->json([
            'segments' => $imageReferences->highlight($expanded),
            'mentions' => $mentions,
            'organization_mentions' => $mentionedOrganizations->get($body, $mentions),
            'guild_mentions' => ShownGuildMentions::get([$expanded], $request->user()),
        ]);
    }
}
