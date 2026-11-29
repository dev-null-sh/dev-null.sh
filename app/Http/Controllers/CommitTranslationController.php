<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Actions\CreateCommitTranslation;
use App\Exceptions\CommitProcessingFailed;
use App\Http\Requests\CreateCommitTranslationRequest;
use App\Http\Requests\ShowCommitTranslationRequest;
use App\Http\Resources\ShownGuildMentions;
use App\Models\Commit;
use App\Services\CommitTranslations;
use Illuminate\Http\JsonResponse;
use Throwable;

final readonly class CommitTranslationController
{
    /**
     * The translation as the viewer reads it, once it is heard to be ready: their own language, for whoever shows it.
     */
    public function show(ShowCommitTranslationRequest $request, Commit $commit, CommitTranslations $translations): JsonResponse
    {
        if ($commit->imagesAreVisibleTo($request->user())) {
            $commit->loadMissing('images');
        } else {
            $commit->unsetRelation('images');
        }

        return response()->json(ShownGuildMentions::of(['translation' => $translations->display($commit, $request->string('language')->value(), includePending: true)], $request->user()))
            ->header('Cache-Control', 'no-store, private');
    }

    public function store(CreateCommitTranslationRequest $request, Commit $commit, CreateCommitTranslation $action, CommitTranslations $translations): JsonResponse
    {
        try {
            $action->handle($commit, $request->string('language')->value());
        } catch (Throwable $throwable) {
            report($throwable instanceof CommitProcessingFailed ? $throwable : new CommitProcessingFailed('Translation', $commit->id, $throwable));

            $message = $throwable instanceof CommitProcessingFailed && $throwable->reason === 'unsupported_source_language'
                ? 'The translation service returned an unsupported source language. Try again.'
                : 'Could not translate this commit. Try again.';

            return response()->json(['message' => $message], 503)
                ->header('Cache-Control', 'no-store, private');
        }

        if ($commit->imagesAreVisibleTo($request->user())) {
            $commit->loadMissing('images');
        } else {
            $commit->unsetRelation('images');
        }

        return response()->json(ShownGuildMentions::of(['translation' => $translations->display($commit, $request->string('language')->value(), includePending: true)], $request->user()))
            ->header('Cache-Control', 'no-store, private');
    }
}
