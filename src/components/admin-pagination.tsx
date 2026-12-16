import { ADMIN_PAGE_SIZE } from "@/lib/admin-data";

export function AdminPagination({
  page,
  total,
  onChange,
}: {
  page: number;
  total: number;
  onChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE));
  if (pages === 1) return null;
  return (
    <nav
      aria-label="Results pagination"
      className="flex flex-wrap items-center justify-end gap-2 p-3 text-sm"
    >
      <span>
        {page * ADMIN_PAGE_SIZE + 1}–{Math.min((page + 1) * ADMIN_PAGE_SIZE, total)} of {total}
      </span>
      <button
        className="min-h-11 rounded-lg border px-3 disabled:opacity-40"
        disabled={page === 0}
        onClick={() => onChange(page - 1)}
      >
        Previous
      </button>
      <button
        className="min-h-11 rounded-lg border px-3 disabled:opacity-40"
        disabled={page + 1 >= pages}
        onClick={() => onChange(page + 1)}
      >
        Next
      </button>
    </nav>
  );
}
