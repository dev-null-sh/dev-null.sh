<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Actions\CreateCommitPastel;
use App\Exceptions\ApiException;
use App\Http\Requests\CreateApiCommitPastelRequest;
use App\Http\Requests\ListApiCommitPasteisRequest;
use App\Http\Resources\CommitResource;
use App\Http\Resources\UserResource;
use App\Models\Commit;
use App\Models\User;
use App\Queries\CommitPageQuery;
use Illuminate\Container\Attributes\CurrentUser;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

final readonly class CommitPastelController
{
    /**
     * Who gave the commit pastéis and how many each, latest first, 20 a page as on the web. People across a block are
     * left out. Pastéis given before givers were recorded have none, so they only count in the commit's pasteis_count.
     */
    public function index(ListApiCommitPasteisRequest $request, #[CurrentUser] User $user, Commit $commit): AnonymousResourceCollection
    {
        return UserResource::collection($commit->pastelGivers()
            ->select(['users.*', 'commit_pasteis.count as pasteis'])
            ->whereNotIn('users.id', $user->idsAcrossBlocks())
            ->latest('commit_pasteis.updated_at')
            ->latest('users.id')
            ->cursorPaginate(20));
    }

    /**
     * Gives the commit one pastel from the user's daily allowance, as the web's pastel button does. It answers with the
     * commit as its page shows it, so the app gets the new pasteis_count, with how many pastéis the user has left
     * today and how many its author has been given in all. With none left, it is a pasteis_exhausted error.
     */
    public function store(CreateApiCommitPastelRequest $request, #[CurrentUser] User $user, Commit $commit, CreateCommitPastel $action, CommitPageQuery $page): CommitResource|JsonResponse
    {
        if (! $action->handle($user, $commit)) {
            return ApiException::pasteisExhausted()->render();
        }

        $commit = $page->get($commit, $user);

        return CommitResource::make($commit)->additional([
            'pasteis_remaining' => $user->refresh()->pasteisRemaining(),
            'pasteis_resets_at' => today()->addDay()->toIso8601ZuluString(),
            'author_pasteis_received' => $commit->user?->pasteis_received,
        ]);
    }
}
