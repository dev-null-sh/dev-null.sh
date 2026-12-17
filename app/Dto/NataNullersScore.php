<?php

declare(strict_types=1);

namespace App\Dto;

/**
 * A high score shared from Nata Nu//ers: a fenced block at the end of a commit body, signed by the device that played.
 *
 * The block is only ever read here; whether the signature is genuine is decided where the commit is posted.
 */
final readonly class NataNullersScore
{
    public const string Namespace = 'devnull-nata-nullers';

    private const string Block = '/^```nata-nullers\n(v1)\.([0-9a-f-]{36})\.(\d{1,9})\.(\d{1,12})\.([A-Za-z0-9+\/=]+)\n```$/m';

    private const string Fence = '/^`{3,}[ \t]*nata-nullers\b.*$/m';

    private function __construct(
        public string $runId,
        public int $score,
        public int $endedAt,
        public string $signature,
    ) {
        //
    }

    /**
     * Reads the score from a commit body, or null unless it holds exactly one well-formed block.
     */
    public static function fromBody(string $body): ?self
    {
        $body = self::normalise($body);

        // A second fence, valid or not, makes the body ambiguous, so it counts for nothing.
        if (preg_match_all(self::Fence, $body) !== 1 || preg_match(self::Block, $body, $matches) !== 1) {
            return null;
        }

        return new self($matches[2], (int) $matches[3], (int) $matches[4], $matches[5]);
    }

    /**
     * The body without its block, so link previews show the sentence alone.
     */
    public static function withoutBlock(string $body): string
    {
        if (! self::fromBody($body) instanceof self) {
            return $body;
        }

        return mb_trim((string) preg_replace('/\n*'.mb_substr(self::Block, 1, -2).'/m', '', self::normalise($body)));
    }

    /**
     * Marks the block among a commit's rendered segments with the score, so the web draws a card in its place, and
     * trims the prose above it so the card sits right under the sentence. Without exactly that block, nothing changes.
     *
     * @param  list<array<string, string|int|null>>  $segments
     * @return list<array<string, string|int|null>>
     */
    public static function markBlock(array $segments, int $score): array
    {
        $at = array_find_key($segments, static fn (array $segment): bool => $segment['type'] === 'block' && $segment['language'] === 'nata-nullers');

        if ($at === null) {
            return $segments;
        }

        $segments[$at]['score'] = $score;

        while (($segments[$at - 1]['type'] ?? null) === 'text') {
            $text = mb_rtrim((string) $segments[$at - 1]['text']);

            if ($text !== '') {
                $segments[$at - 1]['text'] = $text;

                break;
            }

            array_splice($segments, --$at, 1);
        }

        return $segments;
    }

    /**
     * What the device signs. It names the user so a score can't be replayed on another profile.
     */
    public function message(string $userId): string
    {
        return implode("\n", ['nata-nullers:v1', $userId, $this->runId, (string) $this->score, (string) $this->endedAt]);
    }

    private static function normalise(string $body): string
    {
        return str_replace("\r\n", "\n", $body);
    }
}
