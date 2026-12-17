<?php

declare(strict_types=1);

use App\Actions\UpdateCommitNataNullersVerification;
use App\Models\Commit;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Adding the nullable column only needs a moment's lock on commits, and the backfill then updates one commit at a
     * time, each locking only its own row, rather than one transaction holding the table lock throughout.
     */
    public $withinTransaction = false;

    public function up(): void
    {
        DB::statement('alter table commits add column if not exists nata_nullers_verified_at timestamp(0) without time zone');

        $action = resolve(UpdateCommitNataNullersVerification::class);

        // Oldest first, so a run repeated later is the one that loses. Ids are read up front, as marking a commit would
        // shift the rows a paged query returns.
        Commit::query()
            ->whereNull('nata_nullers_verified_at')
            ->where('body', 'like', '%```nata-nullers%')->oldest()
            ->orderBy('id')
            ->pluck('id')
            ->chunk(100)
            ->each(fn ($ids) => Commit::query()->whereKey($ids)->oldest()->orderBy('id')->get(['id', 'author_id', 'body', 'created_at'])->each($action->handleExisting(...)));
    }
};
