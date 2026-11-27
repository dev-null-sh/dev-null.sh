<?php

declare(strict_types=1);

namespace App\Services;

use App\Actions\CreateCommitImages;
use Illuminate\Container\Attributes\Scoped;

/**
 * Turns markdown-style references to attached images into segments. Code is left to CodeSpans, so a token written in
 * an inline code span or a fenced block stays as it was written.
 */
#[Scoped]
final readonly class ImageReferences
{
    /** Keep in sync with resources/js/lib/image-references.ts. Alt text escapes backslashes, brackets, backticks and line breaks. */
    private const string PATTERN = '/!\(([1-9][0-9]*)\)\[((?:\\\\.|[^\\\\\]\r\n])*)\]/';

    public function __construct(private CodeSpans $codeSpans)
    {
        //
    }

    /** The token written into a body to place an attached image. Keep in sync with imageReference() in the client. */
    public function token(int $index, ?string $alt): string
    {
        if ($alt === null) {
            return "!({$index})[]";
        }

        $alt = str_replace('\\', '\\\\', $alt);
        $alt = str_replace(']', '\\]', $alt);
        $alt = str_replace('`', '\\b', $alt);
        $alt = str_replace(["\r\n", "\r", "\n"], '\n', $alt);

        return "!({$index})[{$alt}]";
    }

    /**
     * @return list<array{type: 'text', text: string}|array{type: 'code', code: string}|array{type: 'block', language: string|null, filename: string|null, html: string}|array{type: 'image', index: int, alt: string|null}>
     */
    public function highlight(string $text): array
    {
        $segments = [];

        foreach ($this->codeSpans->highlight($text) as $segment) {
            if ($segment['type'] !== 'text') {
                $segments[] = $segment;

                continue;
            }

            array_push($segments, ...$this->split($segment['text']));
        }

        return $segments;
    }

    /**
     * The body without the references that become images, so a preview measures only the words it shows. References
     * inside code stay as they were written, as do numbers past the images a commit can carry. Pass $images to only
     * remove references with a matching loaded attachment; unmatched tokens stay literal.
     *
     * @param  list<mixed>|null  $images
     */
    public function withoutReferences(string $text, ?array $images = null): string
    {
        if (! str_contains($text, '!(')) {
            return $text;
        }

        $plain = '';

        foreach ($this->codeSpans->split($text) as $partIndex => $part) {
            $plain .= $partIndex % 2 === 1 ? $part : $this->stripProse($part, $images)[0];
        }

        return $plain;
    }

    /**
     * Every reference that becomes an image, with the offset it sat at in {@see withoutReferences()}, so a feed can put
     * as many as fit back among the words it previews.
     *
     * @param  list<mixed>|null  $images
     * @return list<array{offset: int, index: int, alt: string|null, spaceBefore: bool, spaceAfter: bool}>
     */
    public function references(string $text, ?array $images = null): array
    {
        if (! str_contains($text, '!(')) {
            return [];
        }

        $references = [];
        $offset = 0;

        foreach ($this->codeSpans->split($text) as $partIndex => $part) {
            if ($partIndex % 2 === 1) {
                $offset += mb_strlen($part);

                continue;
            }

            [$plain, $found] = $this->stripProse($part, $images);

            foreach ($found as $reference) {
                $references[] = [...$reference, 'offset' => $offset + $reference['offset']];
            }

            $offset += mb_strlen($plain);
        }

        return $references;
    }

    /**
     * Splits a piece of prose into text and image reference segments. References beyond the number of images a commit
     * can carry stay as text, so a draft written before its images are attached keeps what the author typed.
     *
     * @return list<array{type: 'text', text: string}|array{type: 'image', index: int, alt: string|null}>
     */
    public function split(string $prose): array
    {
        if (preg_match_all(self::PATTERN, $prose, $matches, PREG_OFFSET_CAPTURE) === 0) {
            return [['type' => 'text', 'text' => $prose]];
        }

        $segments = [];
        $cursor = 0;

        foreach ($matches[0] as $index => [$token, $position]) {
            $character = mb_strlen(mb_strcut($prose, 0, $position));

            if ($character > $cursor) {
                $segments[] = ['type' => 'text', 'text' => mb_substr($prose, $cursor, $character - $cursor)];
            }

            $number = (int) $matches[1][$index][0];

            if ($number > CreateCommitImages::MAX_IMAGES) {
                $segments[] = ['type' => 'text', 'text' => $token];
            } else {
                $alt = mb_trim($this->unescapeAlt($matches[2][$index][0]));
                $segments[] = ['type' => 'image', 'index' => $number, 'alt' => $alt === '' ? null : $alt];
            }

            $cursor = $character + mb_strlen($token);
        }

        if ($cursor < mb_strlen($prose)) {
            $segments[] = ['type' => 'text', 'text' => mb_substr($prose, $cursor)];
        }

        return $segments;
    }

    /**
     * Removes the references from one piece of prose, reporting where each sat in what is left. With $images, only
     * references with a matching loaded attachment are removed.
     *
     * @param  list<mixed>|null  $images
     * @return array{0: string, 1: list<array{offset: int, index: int, alt: string|null, spaceBefore: bool, spaceAfter: bool}>}
     */
    private function stripProse(string $prose, ?array $images = null): array
    {
        if (preg_match_all(self::PATTERN, $prose, $matches, PREG_OFFSET_CAPTURE) === 0) {
            return [$prose, []];
        }

        $plain = '';
        $references = [];
        $cursor = 0;

        foreach ($matches[0] as $matchIndex => [$token, $position]) {
            $character = mb_strlen(mb_strcut($prose, 0, $position));
            $plain .= $this->joinProse($plain, mb_substr($prose, $cursor, $character - $cursor));
            $number = (int) $matches[1][$matchIndex][0];

            if ($number > CreateCommitImages::MAX_IMAGES || ($images !== null && ! array_key_exists($number - 1, $images))) {
                $plain .= $token;
            } else {
                $references[] = [
                    'offset' => mb_strlen($plain),
                    'index' => $number,
                    'alt' => (($alt = mb_trim($this->unescapeAlt($matches[2][$matchIndex][0]))) !== '' ? $alt : null),
                    'spaceBefore' => $character > 0 && preg_match('/[ \t]$/u', mb_substr($prose, $character - 1, 1)) === 1,
                    'spaceAfter' => preg_match('/^[ \t]/u', mb_substr($prose, $character + mb_strlen($token), 1)) === 1,
                ];
            }

            $cursor = $character + mb_strlen($token);
        }

        return [$plain.$this->joinProse($plain, mb_substr($prose, $cursor)), $references];
    }

    /** Reverses the escapes written by {@see token()}, leaving any other escape as the author typed it. */
    private function unescapeAlt(string $alt): string
    {
        return (string) preg_replace_callback(
            '/\\\\(n|b|\]|\\\\)/u',
            static fn (array $match): string => match ($match[1]) {
                'n' => "\n",
                'b' => '`',
                ']' => ']',
                '\\' => '\\',
                default => $match[0],
            },
            $alt,
        );
    }

    /** A reference usually sits between two spaces, so dropping it would leave two where one read. */
    private function joinProse(string $plain, string $part): string
    {
        if ($plain !== '' && preg_match('/[ \t]$/u', $plain) === 1 && preg_match('/^[ \t]/u', $part) === 1) {
            return mb_substr($part, 1);
        }

        return $part;
    }
}
