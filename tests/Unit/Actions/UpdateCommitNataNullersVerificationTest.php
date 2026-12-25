<?php

declare(strict_types=1);

use App\Actions\UpdateCommitNataNullersVerification;
use App\Dto\NataNullersScore;
use App\Models\Commit;
use App\Models\Device;
use App\Models\Organization;
use App\Models\User;
use Tests\Support\SshKeyPair;

function postedNataNullersCommit(User $user, string $body, ?string $authorId = null): Commit
{
    return Commit::factory()->create(['user_id' => $user->id, 'author_id' => $authorId ?? $user->id, 'body' => $body]);
}

beforeEach(function (): void {
    $this->user = User::factory()->create();
    $this->keyPair = SshKeyPair::generate();
    $this->device = Device::factory()->for($this->user)->withPublicKey($this->keyPair->publicKey)->create();
});

it('verifies a score signed by the posting device', function (): void {
    $commit = postedNataNullersCommit($this->user, signedNataNullersBody($this->keyPair, $this->user->id));

    resolve(UpdateCommitNataNullersVerification::class)->handle($commit, $this->device);
    expect($commit->refresh()->nata_nullers_verified_at)->not->toBeNull();
});

// A real score from the app in the v1 format; a future format version gets its own real example next to it.
// https://dev-null.sh/@shanesmithdev/commits/01a229ec-d2fa-7774-8e2b-d6346966194a
it('verifies a real v1 score posted by the app', function (): void {
    $body = "i got a new high score on Nata Nu//ers: 193\n\n```nata-nullers\nv1.2a47a132-f1a4-48f0-84f3-126724141c9c.193.1795999711.U1NIU0lHAAAAAQAAADMAAAALc3NoLWVkMjU1MTkAAAAgSKSNRSkc88qIW7dyvsI64tgYkyNIzgnTpuYLsmqtuV8AAAAUZGV2bnVsbC1uYXRhLW51bGxlcnMAAAAAAAAABnNoYTUxMgAAAFMAAAALc3NoLWVkMjU1MTkAAABAgEutaOKnYP6K+WpaRqoilU9eIqjMb3NppGoIWr4KtyfkNNj4rfe8nsCg8hWyTjTCXqmgG7LjjdugScD1gJyRAA==\n```";
    $user = User::factory()->create(['id' => '01a16116-5f4d-7272-be3f-c6f63ed42ebb']);
    $device = Device::factory()->for($user)->create(['fingerprint' => 'SHA256:NfsnkEUrhY4ZXytEIDJOPeGK27P1wt6X7Kk6EFi2yG0']);
    $commit = postedNataNullersCommit($user, $body);

    resolve(UpdateCommitNataNullersVerification::class)->handle($commit, $device);

    expect($commit->refresh()->nata_nullers_verified_at)->not->toBeNull();
});

it('does not verify', function (Closure $scenario): void {
    $other = SshKeyPair::generate();
    Device::factory()->for($this->user)->withPublicKey($other->publicKey)->create();
    $someone = User::factory()->create();

    [$body, $authorId] = $scenario($this->user, $this->keyPair, $other, $someone);
    $commit = postedNataNullersCommit($this->user, $body, $authorId);

    resolve(UpdateCommitNataNullersVerification::class)->handle($commit, $this->device);

    expect($commit->refresh()->nata_nullers_verified_at)->toBeNull();
})->with([
    'another device of the same user' => [fn (User $user, SshKeyPair $device, SshKeyPair $other): array => [signedNataNullersBody($other, $user->id), null]],
    'a key from someone else' => [fn (User $user, SshKeyPair $device, SshKeyPair $other, User $someone): array => [signedNataNullersBody(SshKeyPair::generate(), $user->id), null]],
    'a message signed for another user' => [fn (User $user, SshKeyPair $device, SshKeyPair $other, User $someone): array => [signedNataNullersBody($device, $someone->id), null]],
    'the commit namespace' => [fn (User $user, SshKeyPair $device): array => [signedNataNullersBody($device, $user->id, namespace: 'devnull-commit'), null]],
    'an edited score' => [fn (User $user, SshKeyPair $device): array => [signedNataNullersBody($device, $user->id, score: 51), null]],
    'a garbage signature' => [fn (User $user, SshKeyPair $device): array => [signedNataNullersBody($device, $user->id, signature: 'AAAA'), null]],
    'no block' => [fn (): array => ['just words', null]],
    'two blocks' => [fn (User $user, SshKeyPair $device): array => [($body = signedNataNullersBody($device, $user->id))."\n\n".$body, null]],
    'an organisation author' => [fn (User $user, SshKeyPair $device): array => [signedNataNullersBody($device, $user->id), Organization::factory()->create()->id]],
]);

it('does not verify the same run twice', function (): void {
    $body = signedNataNullersBody($this->keyPair, $this->user->id);
    $first = postedNataNullersCommit($this->user, $body);
    $second = postedNataNullersCommit($this->user, $body);
    $action = resolve(UpdateCommitNataNullersVerification::class);

    $action->handle($first, $this->device);
    $action->handle($second, $this->device);

    expect($first->refresh()->nata_nullers_verified_at)->not->toBeNull()
        ->and($second->refresh()->nata_nullers_verified_at)->toBeNull();
});

it('verifies an existing score against current devices', function (string $case, bool $isVerified): void {
    $user = $this->user;
    $body = signedNataNullersBody($this->keyPair, $user->id);
    $authorId = $user->id;

    match ($case) {
        'a revoked device' => $this->device->delete(),
        'a repeated run' => postedNataNullersCommit($user, $body)->forceFill(['nata_nullers_verified_at' => now()])->save(),
        'an organisation author' => $authorId = Organization::factory()->create()->id,
        default => null,
    };

    $commit = postedNataNullersCommit($user, $body, $authorId);
    $commit->forceFill(['created_at' => now()->subDays(3)])->save();

    resolve(UpdateCommitNataNullersVerification::class)->handleExisting($commit);

    expect($commit->refresh()->nata_nullers_verified_at?->toDateTimeString())->toBe($isVerified ? $commit->created_at?->toDateTimeString() : null);
})->with([
    'a current device' => ['a current device', true],
    'a revoked device' => ['a revoked device', false],
    'a repeated run' => ['a repeated run', false],
    'an organisation author' => ['an organisation author', false],
]);

const NATA_NULLERS_PARSER_RUN = '2a47a132-f1a4-48f0-84f3-126724141c9c';

function parserNataNullersBlock(string $payload = 'v1.'.NATA_NULLERS_PARSER_RUN.'.50.1795999711.QUJD', string $info = 'nata-nullers'): string
{
    return "```{$info}\n{$payload}\n```";
}

it('reads the score from a commit', function (): void {
    $body = "i got a new high score on Nata Nu//ers: 50\n\n".parserNataNullersBlock();
    $parsed = NataNullersScore::fromBody($body);

    expect($parsed)->toBeInstanceOf(NataNullersScore::class)
        ->and($parsed->runId)->toBe(NATA_NULLERS_PARSER_RUN)
        ->and($parsed->score)->toBe(50)
        ->and($parsed->endedAt)->toBe(1_795_999_711)
        ->and("v1.{$parsed->runId}.{$parsed->score}.{$parsed->endedAt}.{$parsed->signature}")->toBe(explode("\n", $body)[3]);
});

it('ignores the sentence', function (string $body): void {
    expect(NataNullersScore::fromBody($body)?->score)->toBe(50);
})->with([
    'capitalised' => ['I Got A New High Score On Nata Nu//ers: 50'."\n\n".parserNataNullersBlock()],
    'block alone' => [parserNataNullersBlock()],
    'another sentence' => ['Beat that.'."\n\n".parserNataNullersBlock()],
]);

it('reads bodies with CRLF line endings', function (): void {
    $body = str_replace("\n", "\r\n", "i got a new high score on Nata Nu//ers: 50\n\n".parserNataNullersBlock());

    expect(NataNullersScore::fromBody($body)?->score)->toBe(50)
        ->and(NataNullersScore::withoutBlock($body))->toBe('i got a new high score on Nata Nu//ers: 50');
});

it('returns null for malformed blocks', function (string $body): void {
    expect(NataNullersScore::fromBody($body))->toBeNull();
})->with([
    '35-character uuid' => [parserNataNullersBlock('v1.'.mb_substr(NATA_NULLERS_PARSER_RUN, 1).'.50.1795999711.QUJD')],
    'non-numeric score' => [parserNataNullersBlock('v1.'.NATA_NULLERS_PARSER_RUN.'.abc.1795999711.QUJD')],
    '10-digit score' => [parserNataNullersBlock('v1.'.NATA_NULLERS_PARSER_RUN.'.1234567890.1795999711.QUJD')],
    '13-digit ended-at' => [parserNataNullersBlock('v1.'.NATA_NULLERS_PARSER_RUN.'.50.1795999711123.QUJD')],
    'missing signature' => [parserNataNullersBlock('v1.'.NATA_NULLERS_PARSER_RUN.'.50.1795999711.')],
    'v2' => [parserNataNullersBlock('v2.'.NATA_NULLERS_PARSER_RUN.'.50.1795999711.QUJD')],
    'info string nata-nuller' => [parserNataNullersBlock(info: 'nata-nuller')],
    'info string with extra' => [parserNataNullersBlock(info: 'nata-nullers foo')],
    'extra lines' => ["```nata-nullers\nv1.".NATA_NULLERS_PARSER_RUN.".50.1795999711.QUJD\nmore\n```"],
    'no closing fence' => ["```nata-nullers\nv1.".NATA_NULLERS_PARSER_RUN.'.50.1795999711.QUJD'],
    'no block' => ['just a commit'],
]);

it('returns null when there are two blocks', function (string $second): void {
    expect(NataNullersScore::fromBody(parserNataNullersBlock()."\n\n".$second))->toBeNull();
})->with([
    'valid' => [parserNataNullersBlock()],
    'invalid' => [parserNataNullersBlock('nope')],
]);

it('removes the block for link previews', function (): void {
    expect(NataNullersScore::withoutBlock("i got a new high score on Nata Nu//ers: 50\n\n".parserNataNullersBlock()))->toBe('i got a new high score on Nata Nu//ers: 50')
        ->and(NataNullersScore::withoutBlock('An ordinary body.'))->toBe('An ordinary body.');
});

it('marks the block with the score and trims the prose above it', function (array $before, array $expectedBefore): void {
    $block = ['type' => 'block', 'language' => 'nata-nullers', 'filename' => null, 'html' => '<pre></pre>'];
    $after = ['type' => 'text', 'text' => "\nbelow  "];

    expect(NataNullersScore::markBlock([...$before, $block, $after], 50))->toBe([...$expectedBefore, [...$block, 'score' => 50], $after]);
})->with([
    'sentence' => [[['type' => 'text', 'text' => "Beat that. \n\n"]], [['type' => 'text', 'text' => 'Beat that.']]],
    'only blank lines' => [[['type' => 'code', 'code' => 'x'], ['type' => 'text', 'text' => " \n"]], [['type' => 'code', 'code' => 'x']]],
    'blank lines after a sentence' => [[['type' => 'text', 'text' => "Hi\n"], ['type' => 'text', 'text' => "\n\n"]], [['type' => 'text', 'text' => 'Hi']]],
    'nothing above' => [[], []],
]);

it('leaves segments without the block alone', function (): void {
    $segments = [
        ['type' => 'text', 'text' => "Hi\n"],
        ['type' => 'block', 'language' => 'php', 'filename' => null, 'html' => ''],
        ['type' => 'block', 'language' => null, 'filename' => null, 'html' => ''],
    ];

    expect(NataNullersScore::markBlock($segments, 50))->toBe($segments);
});

it('builds the signed message', function (): void {
    $score = NataNullersScore::fromBody(parserNataNullersBlock());

    expect($score?->message('u-1'))->toBe("nata-nullers:v1\nu-1\n".NATA_NULLERS_PARSER_RUN."\n50\n1795999711")
        ->and(NataNullersScore::Namespace)->toBe('devnull-nata-nullers');
});
