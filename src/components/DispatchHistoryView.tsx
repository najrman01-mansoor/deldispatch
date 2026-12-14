import React, { useMemo, useState } from 'react';
import { Download, RotateCcw, Search } from 'lucide-react';
import { DispatchWithClients, PRODUCT_OPTIONS } from '../types/dispatch';
import { getIstDateInputValue, getIstIsoString } from '../utils/istTime';

interface DispatchHistoryViewProps {
  dispatches: DispatchWithClients[];
  isLoading: boolean;
  onSelectDispatch: (dispatchId: string) => void;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const DispatchHistoryView: React.FC<DispatchHistoryViewProps> = ({
  dispatches,
  isLoading,
  onSelectDispatch,
}) => {
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [modeFilter, setModeFilter] = useState('');
  const [productFilter, setProductFilter] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dispatches.filter(({ master, clients }) => {
      if (fromDate && master.dispatchDate < fromDate) return false;
      if (toDate && master.dispatchDate > toDate) return false;
      if (modeFilter && master.transportMode !== modeFilter) return false;
      if (productFilter && !master.productName.includes(productFilter)) {
        return false;
      }

      if (!q) return true;
      const masterMatch =
        master.dispatchId.toLowerCase().includes(q) ||
        master.dispatchDate.toLowerCase().includes(q) ||
        master.driverName.toLowerCase().includes(q) ||
        master.vehicleNumber.toLowerCase().includes(q) ||
        master.routeName.toLowerCase().includes(q) ||
        master.productName.toLowerCase().includes(q) ||
        master.transportMode.toLowerCase().includes(q);

      if (masterMatch) return true;
      return clients.some(
        (c) =>
          c.clientName.toLowerCase().includes(q) ||
          c.boxNumber.toLowerCase().includes(q) ||
          c.containerBulletsNumber.toLowerCase().includes(q)
      );
    });
  }, [dispatches, search, fromDate, toDate, modeFilter, productFilter]);

  const handleResetFilters = () => {
    setSearch('');
    setFromDate('');
    setToDate('');
    setModeFilter('');
    setProductFilter('');
  };

  const handleExportCsv = () => {
    const headers = [
      'Dispatch_ID',
      'Dispatch_Date',
      'Route_Name',
      'Vehicle_Number',
      'Driver_Name',
      'Product_Name',
      'Transport_Mode',
      'Status',
      'Client_Entry_ID',
      'Client_Name',
      'Order_Quantity',
      'Unit',
      'Calibration_Time',
      'Box_Number',
      'Container_Bullets_Number',
      'Consignment_Image_ID',
      'Created_By',
      'Created_At',
    ];

    const lines: string[] = [headers.join(',')];
    for (const { master, clients } of filtered) {
      if (clients.length === 0) {
        lines.push(
          [
            master.dispatchId,
            master.dispatchDate,
            master.routeName,
            master.vehicleNumber,
            master.driverName,
            master.productName,
            master.transportMode,
            master.status,
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            master.consignmentImageId || '',
            master.createdBy,
            master.createdAt ? getIstIsoString(master.createdAt) : '',
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      } else {
        for (const c of clients) {
          lines.push(
            [
              master.dispatchId,
              master.dispatchDate,
              master.routeName,
              master.vehicleNumber,
              master.driverName,
              master.productName,
              master.transportMode,
              master.status,
              c.clientEntryId,
              c.clientName,
              c.orderQuantity,
              c.unit,
              c.calibrationTime,
              c.boxNumber,
              c.containerBulletsNumber,
              master.consignmentImageId || c.consignmentImageId || '',
              master.createdBy,
              master.createdAt ? getIstIsoString(master.createdAt) : '',
            ]
              .map(escapeCsvCell)
              .join(',')
          );
        }
      }
    }

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shreeji_dispatch_history_${getIstDateInputValue()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Dispatch History
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              Showing {filtered.length} of {dispatches.length} dispatch records
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Filters
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-900 hover:bg-red-950 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel / CSV
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ID, date, driver, vehicle, route, client, product..."
              className="w-full h-9 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-800"
            />
          </div>

          <div>
            <input
              type="date"
              aria-label="From Date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-800"
            />
          </div>

          <div>
            <input
              type="date"
              aria-label="To Date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-800"
            />
          </div>

          <div>
            <select
              aria-label="Filter by Product"
              value={productFilter}
              onChange={(e) => setProductFilter(e.target.value)}
              className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-800"
            >
              <option value="">All Products</option>
              {PRODUCT_OPTIONS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div>
            <select
              aria-label="Filter by Transport Mode"
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-800"
            >
              <option value="">All Modes</option>
              <option value="By Road">By Road</option>
              <option value="By Air">By Air</option>
            </select>
          </div>
        </div>
      </div>

      {/* Results Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {isLoading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-10 bg-slate-100 rounded-md animate-pulse"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            No dispatches match your current search or filter criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">Dispatch ID</th>
                  <th className="py-3 px-4 whitespace-nowrap">Date</th>
                  <th className="py-3 px-4 whitespace-nowrap">Route</th>
                  <th className="py-3 px-4 whitespace-nowrap">Vehicle</th>
                  <th className="py-3 px-4 whitespace-nowrap">Driver</th>
                  <th className="py-3 px-4 whitespace-nowrap">Product</th>
                  <th className="py-3 px-4 whitespace-nowrap">Mode</th>
                  <th className="py-3 px-4 whitespace-nowrap">Clients Preview</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">
                    Count
                  </th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map(({ master, clients }, idx) => {
                  const previewNames = clients
                    .slice(0, 2)
                    .map((c) => c.clientName)
                    .join(', ');
                  const extra =
                    clients.length > 2 ? ` +${clients.length - 2} more` : '';
                  return (
                    <tr
                      key={`${master.dispatchId}-${master.rowNumber ?? idx}`}
                      onClick={() => onSelectDispatch(master.dispatchId)}
                      className="hover:bg-red-50/40 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono font-semibold text-red-800 whitespace-nowrap tabular-nums">
                        {master.dispatchId}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                        {master.dispatchDate}
                      </td>
                      <td className="py-2.5 px-4 text-slate-900 font-medium max-w-[180px] truncate">
                        {master.routeName}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {master.vehicleNumber}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                        {master.driverName}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                        {master.productName}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                        {master.transportMode}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 max-w-[220px] truncate">
                        {previewNames || '—'}
                        {extra}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {clients.length || master.totalClients}
                      </td>
                      <td className="py-2.5 px-4 text-xs font-medium whitespace-nowrap">
                        <span
                          className={
                            master.status === 'Delivered'
                              ? 'text-emerald-700'
                              : master.status === 'Cancelled'
                              ? 'text-red-900'
                              : master.status === 'In Transit'
                              ? 'text-amber-700'
                              : 'text-red-800'
                          }
                        >
                          {master.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
