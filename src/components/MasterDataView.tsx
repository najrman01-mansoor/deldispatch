import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Lock,
  Search,
} from 'lucide-react';
import { MasterDataBundle } from '../types/dispatch';

interface MasterDataViewProps {
  mode: 'clients' | 'vehicles' | 'routes';
  masterData: MasterDataBundle;
}

const PAGE_SIZE = 50;

export const MasterDataView: React.FC<MasterDataViewProps> = ({
  mode,
  masterData,
}) => {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const meta = useMemo(() => {
    if (mode === 'clients') {
      return {
        title: 'Client Master',
        subtitle: 'Read-only directory synced from Shreeji Master Database',
        total: masterData.clients.length,
      };
    }
    if (mode === 'vehicles') {
      return {
        title: 'Vehicle Master',
        subtitle:
          'Read-only fleet & driver directory synced from Shreeji Master Database',
        total: masterData.vehicles.length,
      };
    }
    return {
      title: 'Route Master',
      subtitle:
        'Read-only route & destination directory synced from Shreeji Master Database',
      total: masterData.routes.length,
    };
  }, [mode, masterData]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (mode === 'clients') {
      return masterData.clients.filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          (c.code || '').toLowerCase().includes(q) ||
          (c.city || '').toLowerCase().includes(q)
      );
    }
    if (mode === 'vehicles') {
      return masterData.vehicles.filter(
        (v) =>
          !q ||
          v.vehicleNumber.toLowerCase().includes(q) ||
          (v.driverName || '').toLowerCase().includes(q) ||
          (v.vehicleType || '').toLowerCase().includes(q)
      );
    }
    return masterData.routes.filter(
      (r) =>
        !q ||
        r.routeName.toLowerCase().includes(q) ||
        (r.destination || '').toLowerCase().includes(q) ||
        (r.defaultMode || '').toLowerCase().includes(q)
    );
  }, [mode, masterData, search]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageSlice = filteredRows.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold text-slate-900">
            {meta.title}
          </h2>
          <span className="inline-flex items-center gap-1 text-xs text-slate-500">
            <Lock className="w-3 h-3" />
            Read-Only
          </span>
        </div>
        <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
          {meta.subtitle} · {meta.total} total record
          {meta.total === 1 ? '' : 's'}
        </p>
      </div>

      {/* Search + Count */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full sm:w-96">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={`Search ${meta.title.toLowerCase()}...`}
              className="w-full h-9 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-800"
            />
          </div>
          <div className="text-xs text-slate-500 tabular-nums">
            Showing {filteredRows.length} matching record
            {filteredRows.length === 1 ? '' : 's'}
          </div>
        </div>

        {pageSlice.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            {meta.total === 0
              ? `No ${meta.title.toLowerCase()} records loaded yet. Tap Refresh Master Data to sync.`
              : 'No records match your search query.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4 w-16 tabular-nums">#</th>
                  {mode === 'clients' && (
                    <>
                      <th className="py-3 px-4">Client Name</th>
                      <th className="py-3 px-4">Code / ID</th>
                      <th className="py-3 px-4">City / Location</th>
                    </>
                  )}
                  {mode === 'vehicles' && (
                    <>
                      <th className="py-3 px-4">Vehicle Number</th>
                      <th className="py-3 px-4">Driver Name</th>
                      <th className="py-3 px-4">Vehicle Type / Notes</th>
                    </>
                  )}
                  {mode === 'routes' && (
                    <>
                      <th className="py-3 px-4">Route Name</th>
                      <th className="py-3 px-4">Destination</th>
                      <th className="py-3 px-4">Default Mode</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {mode === 'clients' &&
                  (pageSlice as typeof masterData.clients).map((c, i) => (
                    <tr key={c.name} className="hover:bg-red-50/30">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-400 tabular-nums">
                        {(safePage - 1) * PAGE_SIZE + i + 1}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">
                        {c.name}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-600">
                        {c.code || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">
                        {c.city || '—'}
                      </td>
                    </tr>
                  ))}

                {mode === 'vehicles' &&
                  (pageSlice as typeof masterData.vehicles).map((v, i) => (
                    <tr key={v.vehicleNumber} className="hover:bg-red-50/30">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-400 tabular-nums">
                        {(safePage - 1) * PAGE_SIZE + i + 1}
                      </td>
                      <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                        {v.vehicleNumber}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">
                        {v.driverName || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">
                        {v.vehicleType || '—'}
                      </td>
                    </tr>
                  ))}

                {mode === 'routes' &&
                  (pageSlice as typeof masterData.routes).map((r, i) => (
                    <tr key={r.routeName} className="hover:bg-red-50/30">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-400 tabular-nums">
                        {(safePage - 1) * PAGE_SIZE + i + 1}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">
                        {r.routeName}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">
                        {r.destination || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">
                        {r.defaultMode || '—'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600 tabular-nums">
            <span>
              Page {safePage} of {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-white bg-red-800 hover:bg-red-900 rounded-md disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-white bg-red-800 hover:bg-red-900 rounded-md disabled:opacity-40"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
