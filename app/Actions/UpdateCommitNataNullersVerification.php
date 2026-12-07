<?php

declare(strict_types=1);

namespace App\Actions;

use App\Dto\NataNullersScore;
use App\Dto\SshSignature;
use App\Models\Commit;
use App\Models\Device;
use InvalidArgumentException;

/**
 * Marks a commit's Nata Nu//ers score as verified: signed by the device that posted it, as the user it is posted for.
 * Only the app's own device can vouch for a score, which is why this runs for API posts and nothing else.
 */
final readonly class UpdateCommitNataNullersVerification
{
    /**
     * A run counts once per author, so reposting the same signed block never earns a second card.
     */
    public function handle(Commit $commit, Device $device): void
    {
        $score = NataNullersScore::fromBody($commit->body);

        // A user's profile id is their id, so a commit posted as an organisation never matches.
        if (! $score instanceof NataNullersScore
            || $commit->author_id !== $device->user_id
            || ! $this->isSignedBy($score, $device->user_id, $device->fingerprint)
            || $this->isAlreadyVerified($commit, $score)) {
            return;
        }

        $commit->forceFill(['nata_nullers_verified_at' => now()])->save();
    }

    /**
     * Scores posted before verification existed are checked against the author's current devices, as the posting device
     * is no longer known. A device revoked since leaves its scores unverified. The commit keeps its own date.
     */
    public function handleExisting(Commit $commit): void
    {
        $score = NataNullersScore::fromBody($commit->body);

        if (! $score instanceof NataNullersScore
            || Device::query()->where('user_id', $commit->author_id)->pluck('fingerprint')->doesntContain(fn (string $fingerprint): bool => $this->isSignedBy($score, (string) $commit->author_id, $fingerprint))
            || $this->isAlreadyVerified($commit, $score)) {
            return;
        }

        Commit::query()->whereKey($commit->id)->toBase()->update(['nata_nullers_verified_at' => $commit->created_at]);
    }

    /**
     * Whether the key with this fingerprint signed the score for this user.
     */
    public function isSignedBy(NataNullersScore $score, string $userId, string $fingerprint): bool
    {
        try {
            $signature = SshSignature::parse($score->signature);
        } catch (InvalidArgumentException) {
            return false;
        }

        return $signature->verify($score->message($userId), NataNullersScore::Namespace)
            && hash_equals($fingerprint, $signature->publicKey->fingerprint());
    }

    private function isAlreadyVerified(Commit $commit, NataNullersScore $score): bool
    {
        return Commit::query()
            ->where('author_id', $commit->author_id)
            ->whereKeyNot($commit->id)
            ->whereNotNull('nata_nullers_verified_at')
            ->where('body', 'like', "%.{$score->runId}.%")
            ->exists();
    }
}
