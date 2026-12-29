<?php

declare(strict_types=1);

use App\Contracts\Services\GitHubProvider;
use App\Models\Profile;
use App\Services\OpenGraphCanvas;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Sleep;

it('keeps the PHP heap needed to render a preview below 16 MiB', function (): void {
    $github = resolve(GitHubProvider::class);
    gc_collect_cycles();
    memory_reset_peak_usage();
    $before = memory_get_usage();

    $canvas = new OpenGraphCanvas($github);
    $canvas->rail(90, OpenGraphCanvas::PRIMARY);
    $canvas->text('A preview', 'Geist-SemiBold', 36, 184, 100, OpenGraphCanvas::INK);
    $canvas->footer();
    $canvas->png();

    expect(memory_get_peak_usage() - $before)->toBeLessThan(16 * 1024 * 1024);
});

it('draws the same lettering and node across a strip boundary as inside a strip', function (): void {
    $canvas = resolve(OpenGraphCanvas::class);

    foreach ([90, 315] as $y) {
        $canvas->node($y, OpenGraphCanvas::PRIMARY);
        $canvas->text('Ág', 'Geist-SemiBold', 36, 184, $y + 10, OpenGraphCanvas::INK);
    }

    $image = imagecreatefromstring($canvas->png());
    expect($image)->toBeInstanceOf(GdImage::class);

    $crop = static function (int $y) use ($image): string {
        $area = imagecrop($image, ['x' => 80, 'y' => $y - 40, 'width' => 200, 'height' => 80]);
        ob_start();
        imagepng($area);

        return (string) ob_get_clean();
    };

    $letters = imagecrop($image, ['x' => 180, 'y' => 50, 'width' => 100, 'height' => 80]);

    expect(imagecolorat($image, OpenGraphCanvas::RAIL_X, 90))->toBe(OpenGraphCanvas::PRIMARY)
        ->and(imagecropauto($letters, IMG_CROP_SIDES))->toBeInstanceOf(GdImage::class)
        ->and($crop(90))->toBe($crop(315));
});

it('draws both halves of a round avatar with a single download', function (): void {
    $this->mock(GitHubProvider::class)->shouldReceive('avatar')->once()->andReturn(fakeAvatar());

    $canvas = resolve(OpenGraphCanvas::class);
    $canvas->avatar(Profile::factory()->make(), 100, 50, 80, OpenGraphCanvas::PRIMARY);

    $image = imagecreatefromstring($canvas->png());

    expect($image)->toBeInstanceOf(GdImage::class)
        ->and(imagecolorat($image, 140, 89))->toBe(0xFF0000)
        ->and(imagecolorat($image, 140, 90))->toBe(0xFF0000)
        ->and(imagecolorat($image, 100, 50))->toBe(imagecolorat($image, 0, 0));
});

it('waits for the local renderer without starting another one when it stays busy', function (): void {
    Process::fake();
    Sleep::fake(syncWithCarbon: true);

    $lock = new SplFileObject(resource_path('scripts/open-graph-image.php'));
    $lock->flock(LOCK_EX);

    try {
        expect(fn (): string => resolve(OpenGraphCanvas::class)->png())
            ->toThrow(RuntimeException::class, 'The link preview renderer is busy.');
    } finally {
        $lock->flock(LOCK_UN);
    }

    Process::assertNothingRan();
});
