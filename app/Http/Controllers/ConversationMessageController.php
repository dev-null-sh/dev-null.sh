<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Actions\CreateConversation;
use App\Actions\CreateMessage;
use App\Actions\UpdateMessage;
use App\Http\Requests\CreateConversationMessageRequest;
use App\Http\Requests\ListConversationMessagesRequest;
use App\Http\Requests\UpdateConversationMessageRequest;
use App\Http\Resources\ShownGuildMentions;
use App\Models\Message;
use App\Models\User;
use App\Queries\ConversationThreadQuery;
use Illuminate\Container\Attributes\CurrentUser;
use Illuminate\Http\JsonResponse;

final readonly class ConversationMessageController
{
    public function index(ListConversationMessagesRequest $request, #[CurrentUser] User $user, User $partner, ConversationThreadQuery $threads): JsonResponse
    {
        return response()->json(ShownGuildMentions::of([
            'partner' => $partner,
            ...$threads->get($user, $partner, $request->afterId(), $request->beforeId(), $request->reactionsAfter()),
        ], $user))->header('Cache-Control', 'private, no-store');
    }

    public function store(CreateConversationMessageRequest $request, #[CurrentUser] User $user, User $partner, CreateConversation $createConversation, CreateMessage $action): JsonResponse
    {
        $message = $action->handle(
            $user,
            $createConversation->handle($user, $partner),
            $request->string('body')->value(),
            $request->string('client_id')->value(),
            $request->replyTo(),
            $request->images(),
            $request->imageDescriptions(),
            $request->linkPreview(),
            $request->voice(),
            $request->voiceWaveform(),
        );

        return response()->json(ShownGuildMentions::of(['message' => $message], $user), 201);
    }

    public function update(UpdateConversationMessageRequest $request, User $partner, Message $message, UpdateMessage $action): JsonResponse
    {
        return response()->json(['message' => $action->handle($message, $request->string('body')->value())]);
    }
}
