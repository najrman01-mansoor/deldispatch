import React, { useMemo } from 'react';
import { ArrowRight, Plus, RefreshCw } from 'lucide-react';
import {
  DispatchWithClients,
  MasterDataBundle,
} from '../types/dispatch';

interface DashboardViewProps {
  dispatches: DispatchWithClients[];
  masterData: MasterDataBundle;
  isLoadingDispatches: boolean;
  isRefreshingMaster: boolean;
  onNewDispatch: () => void;
  onOpenHistory: () => void;
  onRefreshAll: () => void;
  onSelectDispatch: (dispatchId: string) => void;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  dispatches,
  masterData,
  isLoadingDispatches,
  isRefreshingMaster,
  onNewDispatch,
  onOpenHistory,
  onRefreshAll,
  onSelectDispatch,
}) => {
  const todayIso = getTodayIso();

  const kpis = useMemo(() => {
    const todays = dispatches.filter((d) => d.master.dispatchDate === todayIso);
    const uniqueRoutesToday = new Set(
      todays.map((d) => d.master.routeName).filter(Boolean)
    );
    const uniqueVehiclesToday = new Set(
      todays.map((d) => d.master.vehicleNumber).filter(Boolean)
    );
    const clientsDispatchedToday = todays.reduce(
      (sum, d) => sum + (d.clients.length || d.master.totalClients || 0),
      0
    );
    const totalOrdersAllTime = dispatches.reduce(
      (sum, d) => sum + (d.clients.length || d.master.totalClients || 0),
      0
    );

    return {
      totalDispatchesToday: todays.length,
      totalRoutesToday: uniqueRoutesToday.size,
      totalVehiclesUsedToday: uniqueVehiclesToday.size,
      totalClientsToday: clientsDispatchedToday,
      totalOrdersAllTime,
    };
  }, [dispatches, todayIso]);

  const recentDispatches = useMemo(() => dispatches.slice(0, 12), [dispatches]);

  return (
    <div className="space-y-6">
      {/* Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Daily Operations Overview
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            Date: {todayIso} · Master Records: {masterData.clients.length} Clients ·{' '}
            {masterData.vehicles.length} Vehicles · {masterData.routes.length}{' '}
            Routes
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onRefreshAll}
            disabled={isRefreshingMaster || isLoadingDispatches}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                isRefreshingMaster || isLoadingDispatches ? 'animate-spin' : ''
              }`}
            />
            Refresh Data
          </button>
          <button
            type="button"
            onClick={onNewDispatch}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            New Dispatch
          </button>
        </div>
      </div>

      {/* 5 KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Total Dispatches Today
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {kpis.totalDispatchesToday}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Active date {todayIso}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Total Routes Today
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {kpis.totalRoutesToday}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Unique destinations covered
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Total Vehicles Used
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {kpis.totalVehiclesUsedToday}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Fleet deployed today
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Total Clients Dispatched
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-red-800">
            {kpis.totalClientsToday}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Client deliveries today
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Total Orders Recorded
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {kpis.totalOrdersAllTime}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Across {dispatches.length} dispatch
            {dispatches.length === 1 ? '' : 'es'}
          </div>
        </div>
      </div>

      {/* Recent Dispatches Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Recent Dispatches
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any Dispatch ID to inspect client orders and consignment image
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenHistory}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors whitespace-nowrap"
          >
            View All History
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {isLoadingDispatches ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div
                key={row}
                className="h-10 bg-slate-100 rounded-md animate-pulse"
              />
            ))}
          </div>
        ) : recentDispatches.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-700">
              No dispatches recorded yet
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Create your first dispatch to see daily route operations here.
            </p>
            <button
              type="button"
              onClick={onNewDispatch}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors"
            >
              Create First Dispatch
            </button>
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
                  <th className="py-3 px-4 text-right whitespace-nowrap">
                    Clients
                  </th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {recentDispatches.map(({ master, clients }, idx) => (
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
                    <td className="py-2.5 px-4 text-slate-900 font-medium max-w-[200px] truncate">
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
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
