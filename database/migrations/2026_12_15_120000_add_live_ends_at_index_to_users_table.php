<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * The index is built without locking the table.
     */
    public $withinTransaction = false;

    /**
     * Only the few people live right now have an end time, so the live list and the job that ends streams read just
     * them instead of every user. A build that fails leaves an invalid index behind, so it is dropped first, for the
     * migration to run again.
     */
    public function up(): void
    {
        DB::statement('drop index concurrently if exists users_live_ends_at_index');
        DB::statement('create index concurrently users_live_ends_at_index on users (live_ends_at) where live_ends_at is not null');
    }
};
