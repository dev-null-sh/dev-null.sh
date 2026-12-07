<?php

declare(strict_types=1);

namespace App\Services;

use Illuminate\Container\Attributes\Scoped;

/**
 * The continuous prefix a feed shows of a commit: short images travel with the words they were written among, the first
 * that cannot fit ends the preview, and the rest wait at the foot of the card.
 */
#[Scoped]
final readonly class FeedBodies
{
    /** The feed body's usual width, and the vertical room its short images can share before the rest move to the foot. */
    private const int FEED_IMAGE_WIDTH = 530;

    private const int FEED_IMAGE_BUDGET = 280;

    /** Two lines of feed text, and the depth of the fade on an image cut at the budget. */
    private const int FEED_IMAGE_FADE_HEIGHT = 48;

    public function __construct(private CommitBodies $commitBodies, private ImageReferences $imageReferences)
    {
        //
    }

    /**
     * A feed preview, or null when the body needs none. Passing null for $images means the attachment metadata was not
     * loaded, which is different from an empty collection: never guess that references have no images to show.
     *
     * @param  list<array<string, mixed>|object>|null  $images
     * @return list<array<string, mixed>>|null
     */
    public function segments(string $body, ?array $images): ?array
    {
        if ($images === null) {
            return null;
        }

        $body = str_replace("\r\n", "\n", $body);
        $text = $this->imageReferences->withoutReferences($body, $images);
        $excerpt = $this->commitBodies->excerpt($text);
        $references = $this->imageReferences->references($body, $images);

        if ($excerpt === null && count($references) <= 1) {
            return null;
        }

        [$content, $ellipsis] = $excerpt === null ? [$text, ''] : $this->splitEllipsis($excerpt);
        $within = array_values(array_filter(
            $references,
            static fn (array $reference): bool => $reference['offset'] <= mb_strlen($content),
        ));
        $fitting = $this->fittingReferences($within, $images);

        if ($fitting['cutOffset'] !== null) {
            $content = mb_substr($content, 0, $fitting['cutOffset']);
            $ellipsis = $this->cutEllipsis($text, $fitting, $ellipsis);
        }

        $shown = array_map(static fn (array $item): array => $item['reference'], $fitting['shown']);
        $segments = $shown === []
            ? $this->imageReferences->highlight($content.$ellipsis)
            : $this->imageReferences->highlight($this->withReferences($content, $shown, $ellipsis));

        return $this->withFadedImage($segments, $fitting['shown']);
    }

    /**
     * Takes full images until their height budget runs out, then keeps a final image when two text lines of room remain.
     * Anything past that boundary waits at the foot, so the preview never continues with text whose image was left out.
     *
     * @param  list<array{offset: int, index: int, alt: string|null, spaceBefore: bool, spaceAfter: bool}>  $references
     * @param  list<array<string, mixed>|object>  $images
     * @return array{shown: list<array{reference: array{offset: int, index: int, alt: string|null, spaceBefore: bool, spaceAfter: bool}, visibleHeight: int|null}>, cutOffset: int|null}
     */
    private function fittingReferences(array $references, array $images): array
    {
        if ($images === []) {
            return ['shown' => [], 'cutOffset' => null];
        }

        $shown = [];
        $height = 0;

        foreach ($references as $reference) {
            $image = $this->imageHeight($images[$reference['index'] - 1] ?? null);

            // Unknown dimensions cannot be fitted. Stop at the last image we could show: its crop or the missing image
            // ends the excerpt, so prose that followed it waits at the foot too.
            if ($image === null) {
                return ['shown' => $shown, 'cutOffset' => $this->cutOffset($shown, $reference)];
            }

            if ($height + $image > self::FEED_IMAGE_BUDGET) {
                $remaining = self::FEED_IMAGE_BUDGET - $height;

                if ($remaining >= self::FEED_IMAGE_FADE_HEIGHT) {
                    $shown[] = ['reference' => $reference, 'visibleHeight' => $remaining];
                }

                return ['shown' => $shown, 'cutOffset' => $this->cutOffset($shown, $reference)];
            }

            $shown[] = ['reference' => $reference, 'visibleHeight' => null];
            $height += $image;
        }

        return ['shown' => $shown, 'cutOffset' => null];
    }

    /**
     * The excerpt ends after the last image that fits, or before the first one that cannot. Text between images is part
     * of the same excerpt, so a partial or missing image does not leave its trailing prose hanging below the feed.
     *
     * @param  list<array{reference: array{offset: int, index: int, alt: string|null, spaceBefore: bool, spaceAfter: bool}, visibleHeight: int|null}>  $shown
     * @param  array{offset: int, index: int, alt: string|null, spaceBefore: bool, spaceAfter: bool}  $stopping
     */
    private function cutOffset(array $shown, array $stopping): int
    {
        $last = end($shown);

        return $last === false ? $stopping['offset'] : $last['reference']['offset'];
    }

    /**
     * A cropped image already shows that it continues. Otherwise an ellipsis marks prose left out at the image boundary;
     * image references and their alt descriptions do not count as prose.
     *
     * @param  array{shown: list<array{reference: array<string, mixed>, visibleHeight: int|null}>, cutOffset: int|null}  $fitting
     */
    private function cutEllipsis(string $text, array $fitting, string $ellipsis): string
    {
        if ($ellipsis !== '') {
            return $ellipsis;
        }

        $last = end($fitting['shown']);

        if ($last !== false && $last['visibleHeight'] !== null) {
            return '';
        }

        return mb_trim(mb_substr($text, $fitting['cutOffset'])) === '' ? '' : '…';
    }

    /**
     * Marks the final image as partly shown so the client can clip and fade its bottom.
     *
     * @param  list<array<string, mixed>>  $segments
     * @param  list<array{reference: array<string, mixed>, visibleHeight: int|null}>  $shown
     * @return list<array<string, mixed>>
     */
    private function withFadedImage(array $segments, array $shown): array
    {
        $height = null;

        foreach ($shown as $item) {
            if ($item['visibleHeight'] !== null) {
                $height = $item['visibleHeight'];
            }
        }

        if ($height === null) {
            return $segments;
        }

        for ($index = count($segments) - 1; $index >= 0; $index--) {
            if ($segments[$index]['type'] === 'image') {
                $segments[$index]['visibleHeight'] = $height;

                break;
            }
        }

        return $segments;
    }

    /** How tall an attachment renders at the feed body's usual width, or null when its size is unknown. */
    private function imageHeight(mixed $image): ?int
    {
        $width = data_get($image, 'width');
        $height = data_get($image, 'height');

        if (! is_numeric($width) || ! is_numeric($height) || $width <= 0 || $height <= 0) {
            return null;
        }

        return (int) round(min((float) $height, self::FEED_IMAGE_WIDTH * (float) $height / (float) $width));
    }

    /**
     * Puts image references back at the offsets they held in the text without references, along with the spaces that
     * dropping them would have left doubled. Right to left, so earlier offsets stay valid.
     *
     * @param  list<array{offset: int, index: int, alt: string|null, spaceBefore: bool, spaceAfter: bool}>  $references
     */
    private function withReferences(string $text, array $references, string $suffix = ''): string
    {
        foreach (array_reverse($references) as $reference) {
            $token = $this->imageReferences->token($reference['index'], $reference['alt']);
            $space = $reference['spaceBefore'] && $reference['spaceAfter'] ? ' ' : '';

            $text = mb_substr($text, 0, $reference['offset']).$token.$space.mb_substr($text, $reference['offset']);
        }

        return $text.$suffix;
    }

    /**
     * @return array{0: string, 1: string}
     */
    private function splitEllipsis(string $excerpt): array
    {
        if (str_ends_with($excerpt, "\n…")) {
            return [mb_substr($excerpt, 0, -2), "\n…"];
        }

        if (str_ends_with($excerpt, '…')) {
            return [mb_substr($excerpt, 0, -1), '…'];
        }

        return [$excerpt, ''];
    }
}
