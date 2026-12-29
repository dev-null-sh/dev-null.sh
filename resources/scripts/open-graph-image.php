<?php

declare(strict_types=1);

// GD can warn and still produce a partial image. Never let it reach the preview cache.
set_error_handler(static fn (): never => exit(1));

[$width, $height, $stripHeight, $scale, $background, $operations] = json_decode(stream_get_contents(STDIN), true, flags: JSON_THROW_ON_ERROR);

foreach ($operations as $index => $operation) {
    if ($operation[0] === 'avatar') {
        $operations[$index][4] = imagecreatefromstring(base64_decode($operation[4], true));
    }
}

$output = imagecreatetruecolor($width, $height);
$strip = imagecreatetruecolor($width * $scale, $stripHeight * $scale);

// Replay in paint order. Each strip starts on a whole output pixel to avoid seams.
for ($y = 0; $y < $height; $y += $stripHeight) {
    $offset = $y * $scale;
    imagefilledrectangle($strip, 0, 0, imagesx($strip) - 1, imagesy($strip) - 1, $background);

    foreach ($operations as $operation) {
        switch ($operation[0]) {
            case 'avatar':
                [, $x, $top, $pixels, $avatar] = $operation;

                if ($top - $offset < imagesy($strip) && $top - $offset + $pixels > 0) {
                    imagecopy($strip, $avatar, $x, $top - $offset, 0, 0, $pixels, $pixels);
                }

                break;
            case 'text':
                [, $points, $x, $baseline, $color, $font, $text, $top, $bottom] = $operation;
                $baseline -= $offset;

                // The font bounds are rounded to whole output pixels.
                if ($baseline + ($bottom + 1) * $scale >= 0 && $baseline + ($top - 1) * $scale < imagesy($strip)) {
                    imagettftext($strip, $points, 0, $x, $baseline, $color, $font, $text);
                }

                break;
            case 'circle':
                [, $x, $centerY, $diameter, $color] = $operation;
                imagefilledellipse($strip, $x, $centerY - $offset, $diameter, $diameter, $color);
                break;
            case 'polygon':
                [, $points, $color] = $operation;

                for ($i = 1; $i < count($points); $i += 2) {
                    $points[$i] -= $offset;
                }

                imagefilledpolygon($strip, $points, $color);
                break;
            case 'rectangle':
                [, $left, $top, $right, $bottom, $color] = $operation;
                imagefilledrectangle($strip, $left, $top - $offset, $right, $bottom - $offset, $color);
                break;
            default:
                exit(1);
        }
    }

    imagecopyresampled($output, $strip, 0, $y, 0, 0, $width, $stripHeight, imagesx($strip), imagesy($strip));
}

unset($strip);
imagepng($output);
