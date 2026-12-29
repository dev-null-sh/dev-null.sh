<?php

declare(strict_types=1);

namespace App\Services;

use App\Contracts\Services\GitHubProvider;
use App\Models\Organization;
use App\Models\Profile;
use App\Models\User;
use GdImage;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Sleep;
use RuntimeException;
use SplFileObject;

use function Illuminate\Support\php_binary;

/**
 * Draws link preview images in the light Commit Graph theme. Everything is drawn at twice the size and scaled down, since GD only anti-aliases text.
 */
final class OpenGraphCanvas
{
    public const int WIDTH = 1200;

    public const int HEIGHT = 630;

    public const int INK = 0x121417;

    public const int INK_MUTED = 0x5B616B;

    /**
     * /dev/null's blue, the lane of organizations until their admins choose one.
     */
    public const int PRIMARY = 0x3B6FE0;

    public const int RAIL_X = 112;

    public const int CONTENT_X = 184;

    public const int CONTENT_RIGHT = 1104;

    public const int FOOTER_RULE_Y = 456;

    public const int FOOTER_BASELINE = 524;

    private const int SCALE = 2;

    // Seven equal strips keep the supersampled surface close to 2 MiB.
    private const int STRIP_HEIGHT = 90;

    private const int SHELL = 0xF6F7F8;

    private const int HAIRLINE = 0xE1E4E8;

    private const int RAIL = 0xD3D7DD;

    private const int WHITE = 0xFFFFFF;

    private const int TRANSPARENT = 0x7F000000;

    private const array LANES = [0xD9480F, 0x2F9E44, 0x9C36B5, 0x0C8599, 0xC2255C, 0xB7791F];

    /**
     * @var list<
     *     array{'avatar', int, int, int, string}
     *     |array{'text', float, int, int, int, string, string, int, int}
     *     |array{'circle', int, int, int, int}
     *     |array{'polygon', list<int>, int}
     *     |array{'rectangle', int, int, int, int, int}
     * >
     */
    private array $operations = [];

    public function __construct(private readonly GitHubProvider $github)
    {
        //
    }

    public function lane(int|string $lane): int
    {
        return is_string($lane) ? (int) hexdec(mb_substr($lane, 1)) : self::LANES[$lane];
    }

    /**
     * The rail runs gray down to the first node and in the lane after it.
     */
    public function rail(int $y, int $lane): void
    {
        $this->rect(self::RAIL_X - 2, 0, self::RAIL_X + 2, $y, self::RAIL);
        $this->rect(self::RAIL_X - 2, $y, self::RAIL_X + 2, self::HEIGHT, $lane);
        $this->node($y, $lane);
    }

    public function node(int $y, int $lane): void
    {
        $this->circle(self::RAIL_X, $y, 16, $lane);
        $this->circle(self::RAIL_X, $y, 12, self::SHELL);
        $this->circle(self::RAIL_X, $y, 8, $lane);
    }

    /**
     * Round for people, and square for organizations, like on GitHub, so they never pass for a person.
     *
     * @param  positive-int  $size
     */
    public function avatar(User|Organization|Profile $owner, int $x, int $y, int $size, int $lane): void
    {
        $radius = $size / 2;
        $corner = $owner instanceof Organization ? $size * 0.18 : $radius;
        $centerX = $x + $radius;
        $centerY = $y + $radius;

        $this->roundedSquare($x - 10, $y - 10, $size + 20, $corner + 10, $lane);
        $this->roundedSquare($x - 6, $y - 6, $size + 12, $corner + 6, self::SHELL);

        $source = $this->download($owner->avatar_url);

        if (! $source instanceof GdImage) {
            $this->roundedSquare($x, $y, $size, $corner, $lane);

            $initial = mb_strtoupper(mb_substr($this->name($owner), 0, 1));
            $fontSize = (int) round($size * 0.474);
            $box = $this->box($initial, 'Geist-SemiBold', $fontSize);

            $this->text($initial, 'Geist-SemiBold', $fontSize, (int) round($centerX - ($box['left'] + $box['right']) / 2), (int) round($centerY - ($box['top'] + $box['bottom']) / 2), self::WHITE);

            return;
        }

        $pixels = $size * self::SCALE;
        $avatar = imagecreatetruecolor($pixels, $pixels);
        assert($avatar instanceof GdImage);

        imagefilledrectangle($avatar, 0, 0, $pixels - 1, $pixels - 1, self::SHELL);
        imagecopyresampled($avatar, $source, 0, 0, 0, 0, $pixels, $pixels, imagesx($source), imagesy($source));

        $center = ($pixels - 1) / 2;
        $straight = $pixels / 2 - $corner * self::SCALE;

        imagealphablending($avatar, false);

        for ($row = 0; $row < $pixels; $row++) {
            for ($column = 0; $column < $pixels; $column++) {
                if (max(0, abs($column - $center) - $straight) ** 2 + max(0, abs($row - $center) - $straight) ** 2 > ($corner * self::SCALE) ** 2) {
                    imagesetpixel($avatar, $column, $row, self::TRANSPARENT);
                }
            }
        }

        imagesavealpha($avatar, true);
        ob_start();
        imagepng($avatar, null, 0);

        $this->operations[] = ['avatar', $x * self::SCALE, $y * self::SCALE, $pixels, base64_encode((string) ob_get_clean())];
    }

    /**
     * The mono handle, led by a dot in the user's lane.
     */
    public function handle(User|Organization|Profile $owner, int $size, int $x, int $y, int $width, int $lane): void
    {
        $this->circle($x + $size * 0.22, $y - $size * 0.34, $size * 0.22, $lane);

        $offset = (int) round($size * 0.875);

        $this->text($this->truncate('@'.$owner->handle, 'GeistMono-Regular', $size, $width - $offset), 'GeistMono-Regular', $size, $x + $offset, $y, self::INK_MUTED);
    }

    /**
     * A mono number followed by its sans label, returning where the next one starts.
     */
    public function count(int $count, string $label, int $x): int
    {
        $number = number_format($count);

        $this->text($number, 'GeistMono-Medium', 30, $x, self::FOOTER_BASELINE, self::INK);
        $x += $this->width($number, 'GeistMono-Medium', 30) + 10;

        $this->text($label, 'Geist-Regular', 30, $x, self::FOOTER_BASELINE, self::INK_MUTED);

        return $x + $this->width($label, 'Geist-Regular', 30) + 36;
    }

    /**
     * The hairline above the footer and the /dev/null wordmark on its right.
     */
    public function footer(): void
    {
        $this->rect(self::CONTENT_X, self::FOOTER_RULE_Y, self::CONTENT_RIGHT, self::FOOTER_RULE_Y + 2, self::HAIRLINE);

        $label = '/dev/null';
        $x = self::CONTENT_RIGHT - $this->width($label, 'Geist-SemiBold', 32);

        $this->text($label, 'Geist-SemiBold', 32, $x, self::FOOTER_BASELINE, self::INK);

        $size = 32;
        $left = $x - 8 - $size;
        $top = self::FOOTER_BASELINE - 11 - $size / 2;

        foreach ([
            [[[2, 42], [12, 42], [26, 6], [16, 6]], self::INK],
            [[[17.81, 43.5], [31.03, 43.5], [46.19, 4.5], [32.97, 4.5]], self::LANES[0]],
            [[[22.19, 40.5], [35.03, 7.5], [41.81, 7.5], [28.97, 40.5]], self::SHELL],
        ] as [$corners, $color]) {
            $this->polygon($corners, $left, $top, $size, $color);
        }
    }

    /**
     * The name as Geist can draw it, or the handle when nothing is left.
     */
    public function name(User|Organization|Profile $owner): string
    {
        $name = $this->clean($owner->name);

        return $name === '' ? $owner->handle : $name;
    }

    /**
     * Wraps every line of the text on words, and long unbroken words (URLs) by character.
     *
     * @return list<string>
     */
    public function wrap(string $text, string $font, int $size, int $width): array
    {
        $lines = [];

        foreach (preg_split('/\R/u', $text) ?: [] as $paragraph) {
            $lines = [...$lines, ...$this->wrapParagraph($this->clean($paragraph), $font, $size, $width)];
        }

        return $lines;
    }

    /**
     * Keeps the first lines, ending the last one kept with an ellipsis when some are cut.
     *
     * @param  list<string>  $lines
     * @return list<string>
     */
    public function clamp(array $lines, int $count, string $font, int $size, int $width): array
    {
        if (count($lines) <= $count) {
            return $lines;
        }

        return [
            ...array_slice($lines, 0, $count - 1),
            $this->truncate($lines[$count - 1], $font, $size, $width, force: true),
        ];
    }

    public function truncate(string $text, string $font, int $size, int $width, bool $force = false): string
    {
        if (! $force && $this->width($text, $font, $size) <= $width) {
            return $text;
        }

        while ($text !== '' && $this->width($this->ellipsis($text), $font, $size) > $width) {
            $text = mb_substr($text, 0, -1);
        }

        return $this->ellipsis($text);
    }

    /**
     * Geist has no emoji, so they are dropped rather than rendered as empty boxes.
     */
    public function clean(string $text): string
    {
        $text = (string) preg_replace('/[\p{Extended_Pictographic}\x{FE0F}\x{200D}\x{20E3}]/u', '', $text);

        return mb_trim((string) preg_replace('/\s+/u', ' ', $text));
    }

    public function text(string $text, string $font, int $size, int $x, int $y, int $color): void
    {
        $points = $this->points($size);
        $path = $this->font($font);
        $box = $this->box($text, $font, $size);

        $this->operations[] = ['text', $points, $x * self::SCALE, $y * self::SCALE, $color, $path, $text, $box['top'], $box['bottom']];
    }

    public function width(string $text, string $font, int $size): int
    {
        $box = $this->box($text, $font, $size);

        return $box['right'] - $box['left'];
    }

    public function png(): string
    {
        // A short-lived process releases native FreeType allocations that outlive an Octane request.
        $script = resource_path('scripts/open-graph-image.php');

        // Lock the local script without writing it, so each instance runs at most one renderer.
        $lock = new SplFileObject($script, 're');
        $deadline = now()->addSeconds(8);

        while (! $lock->flock(LOCK_EX | LOCK_NB)) {
            throw_if($deadline->isPast(), RuntimeException::class, 'The link preview renderer is busy.');

            Sleep::for(10)->milliseconds();
        }

        try {
            $drawing = [self::WIDTH, self::HEIGHT, self::STRIP_HEIGHT, self::SCALE, self::SHELL, $this->operations];

            $result = Process::timeout(5)
                ->env(array_fill_keys(array_keys(getenv() + $_ENV), false))
                ->input(json_encode($drawing, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES))
                ->run([php_binary(), '-d', 'memory_limit=64M', '-d', 'display_errors=stderr', $script]);
        } finally {
            $lock->flock(LOCK_UN);
        }

        $png = $result->output();

        throw_if(
            $result->failed() || ! str_starts_with($png, "\x89PNG\r\n\x1a\n") || ! str_ends_with($png, "\x00\x00\x00\x00IEND\xaeB\x60\x82"),
            RuntimeException::class,
            'Unable to render the link preview.',
        );

        return $png;
    }

    /**
     * @return list<string>
     */
    private function wrapParagraph(string $text, string $font, int $size, int $width): array
    {
        $lines = [''];

        foreach (explode(' ', $text) as $word) {
            $current = array_key_last($lines);
            $candidate = mb_ltrim($lines[$current].' '.$word);

            if ($this->width($candidate, $font, $size) <= $width) {
                $lines[$current] = $candidate;

                continue;
            }

            if ($this->width($word, $font, $size) <= $width) {
                $lines[] = $word;

                continue;
            }

            if ($lines[$current] !== '') {
                $lines[$current] .= ' ';
            }

            foreach (mb_str_split($word) as $character) {
                $current = array_key_last($lines);

                if ($this->width($lines[$current].$character, $font, $size) > $width) {
                    $lines[] = '';
                    $current++;
                }

                $lines[$current] .= $character;
            }
        }

        return array_values(array_filter($lines, fn (string $line): bool => $line !== ''));
    }

    private function download(?string $url): ?GdImage
    {
        $body = $url === null ? null : $this->github->avatar($url);

        if ($body === null || @getimagesizefromstring($body) === false) {
            return null;
        }

        $avatar = @imagecreatefromstring($body);

        return $avatar instanceof GdImage ? $avatar : null;
    }

    private function ellipsis(string $text): string
    {
        return mb_rtrim($text, ' ,;:.-').'…';
    }

    /**
     * @return array{left: int, right: int, top: int, bottom: int}
     */
    private function box(string $text, string $font, int $size): array
    {
        $box = imagettfbbox($this->points($size), 0, $this->font($font), $text);

        throw_if($box === false, RuntimeException::class, "Unable to measure text with [{$font}].");

        return [
            'left' => intdiv(Arr::integer($box, 0), self::SCALE),
            'right' => intdiv(Arr::integer($box, 2), self::SCALE),
            'top' => intdiv(Arr::integer($box, 5), self::SCALE),
            'bottom' => intdiv(Arr::integer($box, 1), self::SCALE),
        ];
    }

    private function points(int $pixels): float
    {
        return $pixels * self::SCALE * 0.75;
    }

    private function font(string $name): string
    {
        return resource_path("fonts/{$name}.ttf");
    }

    private function circle(float $x, float $y, float $radius, int $color): void
    {
        $centerX = (int) round($x * self::SCALE);
        $centerY = (int) round($y * self::SCALE);
        $diameter = (int) round($radius * 2 * self::SCALE);

        $this->operations[] = ['circle', $centerX, $centerY, $diameter, $color];
    }

    /**
     * A square with rounded corners, which is a circle when the corners meet.
     */
    private function roundedSquare(float $x, float $y, float $size, float $corner, int $color): void
    {
        if ($corner * 2 >= $size) {
            $this->circle($x + $size / 2, $y + $size / 2, $size / 2, $color);

            return;
        }

        foreach ([[$x + $corner, $y, $size - $corner * 2, $size], [$x, $y + $corner, $size, $size - $corner * 2]] as [$left, $top, $width, $height]) {
            $this->rect($left, $top, $left + $width, $top + $height, $color);
        }

        foreach ([[$x + $corner, $y + $corner], [$x + $size - $corner, $y + $corner], [$x + $corner, $y + $size - $corner], [$x + $size - $corner, $y + $size - $corner]] as [$centerX, $centerY]) {
            $this->circle($centerX, $centerY, $corner, $color);
        }
    }

    /**
     * Fills a polygon given in the logo's 48 unit grid, cropped to the 45 unit square around the mark like favicon.svg.
     *
     * @param  list<array{float|int, float|int}>  $corners
     */
    private function polygon(array $corners, float $left, float $top, int $size, int $color): void
    {
        $unit = $size / 45;
        $points = [];

        foreach ($corners as [$x, $y]) {
            $points[] = (int) round(($left + ($x - 1.6) * $unit) * self::SCALE);
            $points[] = (int) round(($top + ($y - 1.5) * $unit) * self::SCALE);
        }

        $this->operations[] = ['polygon', $points, $color];
    }

    private function rect(float $x1, float $y1, float $x2, float $y2, int $color): void
    {
        $left = (int) round($x1 * self::SCALE);
        $top = (int) round($y1 * self::SCALE);
        $right = (int) round($x2 * self::SCALE) - 1;
        $bottom = (int) round($y2 * self::SCALE) - 1;

        $this->operations[] = ['rectangle', $left, $top, $right, $bottom, $color];
    }
}
