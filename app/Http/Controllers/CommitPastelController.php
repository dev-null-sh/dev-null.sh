<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Actions\CreateCommitPastel;
use App\Enums\PastelVariant;
use App\Http\Requests\CreateCommitPastelRequest;
use App\Http\Requests\ListCommitPasteisRequest;
use App\Models\Commit;
use App\Models\User;
use Illuminate\Container\Attributes\CurrentUser;
use Illuminate\Http\JsonResponse;

final readonly class CommitPastelController
{
    /**
     * Who gave the commit pastéis and how many each, latest first. People across a block with the author are left out, like everywhere else.
     */
    public function index(ListCommitPasteisRequest $request, #[CurrentUser] User $user, Commit $commit): JsonResponse
    {
        $givers = $commit->pastelGivers()
            ->select(['users.*', 'commit_pasteis.count as pasteis'])
            ->whereNotIn('users.id', $user->idsAcrossBlocks())
            ->latest('commit_pasteis.updated_at')
            ->latest('users.id')
            ->cursorPaginate(20);

        foreach ($givers->items() as $giver) {
            $giver->makeHidden('pivot');
        }

        return response()->json($givers);
    }

    public function store(CreateCommitPastelRequest $request, #[CurrentUser] User $user, Commit $commit, CreateCommitPastel $action): JsonResponse
    {
        $awarded = $action->handle($user, $commit, $request->variant());

        return response()->json([
            'pasteis_count' => $commit->refresh()->pasteis_count,
            'pasteis_diamond_count' => $commit->pasteis_diamond_count,
            'pasteis_frosted_count' => $commit->pasteis_frosted_count,
            'remaining' => $user->refresh()->pasteisRemaining(),
            ...$user->diamondPasteisAllowance(),
            'day' => today()->toDateString(),
            'recipient' => [
                'id' => $commit->user_id,
                'pasteis_received' => $commit->user?->pasteis_received,
                'pasteis_diamond_received' => $commit->user?->pasteis_diamond_received,
                'pasteis_frosted_received' => $commit->user?->pasteis_frosted_received,
            ],
            ...$awarded ? [] : ['errors' => ['pastel' => [$request->variant() === PastelVariant::Diamond ? 'You already gave your Diamond this week. Your next one arrives on Monday at 00:00 UTC.' : 'you ran out of pastéis. wait until tomorrow.']]],
        ], $awarded ? 200 : 422);
    }
}
