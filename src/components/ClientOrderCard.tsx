import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ClientOrderDraft, OrderUnit } from '../types/dispatch';
import { SearchableOption, SearchableSelect } from './SearchableSelect';
import { RailwayTimeInput } from './RailwayTimeInput';

export interface ClientCardErrors {
  clientName?: string;
  orderQuantity?: string;
  calibrationTime?: string;
  boxNumber?: string;
  containerBulletsNumber?: string;
}

interface ClientOrderCardProps {
  index: number;
  totalCards: number;
  draft: ClientOrderDraft;
  clientOptions: SearchableOption[];
  errors?: ClientCardErrors;
  disabled?: boolean;
  onUpdate: (localId: string, patch: Partial<ClientOrderDraft>) => void;
  onAddAfter: (localId: string) => void;
  onRemove: (localId: string) => void;
}

export const ClientOrderCard: React.FC<ClientOrderCardProps> = ({
  index,
  totalCards,
  draft,
  clientOptions,
  errors,
  disabled = false,
  onUpdate,
  onAddAfter,
  onRemove,
}) => {
  return (
    <div
      id={`client-card-${draft.localId}`}
      className="bg-white border border-slate-200 rounded-xl p-5 transition-colors"
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
        <div className="flex items-center gap-2 text-sm">
          <span className="font-mono font-semibold text-red-800 tabular-nums">
            Client Order #{String(index + 1).padStart(2, '0')}
          </span>
          {draft.clientName && (
            <>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="font-medium text-slate-800 truncate max-w-[320px]">
                {draft.clientName}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onAddAfter(draft.localId)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Client
          </button>

          <button
            type="button"
            disabled={disabled || totalCards <= 1}
            onClick={() => onRemove(draft.localId)}
            title={
              totalCards <= 1
                ? 'At least one client order is required'
                : 'Remove this client order'
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-900 hover:bg-red-950 rounded-lg transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Remove Client
          </button>
        </div>
      </div>

      {/* Form Fields */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
        {/* Client Name Searchable Autocomplete */}
        <div className="sm:col-span-2 lg:col-span-4">
          <SearchableSelect
            id={`client-name-${draft.localId}`}
            label="Client Name"
            required
            placeholder="Search from Client Master (type name, city, or code)..."
            value={draft.clientName}
            onChange={(val) =>
              onUpdate(draft.localId, { clientName: val })
            }
            options={clientOptions}
            emptyMessage="No matching client found in Client Master"
            disabled={disabled}
            error={errors?.clientName}
          />
        </div>

        {/* Order Quantity & Unit */}
        <div>
          <label
            htmlFor={`qty-${draft.localId}`}
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            Order Quantity <span className="text-red-800">*</span>
          </label>
          <div className="flex gap-2">
            <input
              id={`qty-${draft.localId}`}
              type="number"
              step="any"
              min="0.01"
              disabled={disabled}
              placeholder="0.00"
              value={draft.orderQuantity}
              onChange={(e) =>
                onUpdate(draft.localId, { orderQuantity: e.target.value })
              }
              className={`w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-red-800/20 ${
                errors?.orderQuantity
                  ? 'border-red-800 focus:border-red-900'
                  : 'border-slate-300 focus:border-red-800'
              }`}
            />
            <select
              aria-label="Unit"
              disabled={disabled}
              value={draft.unit}
              onChange={(e) =>
                onUpdate(draft.localId, {
                  unit: e.target.value as OrderUnit,
                })
              }
              className="w-24 shrink-0 h-10 px-2.5 text-sm font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-800/20 focus:border-red-800"
            >
              <option value="mCi">mCi</option>
              <option value="Dose">Dose</option>
            </select>
          </div>
          {errors?.orderQuantity && (
            <p className="mt-1 text-xs text-red-800">{errors.orderQuantity}</p>
          )}
        </div>

        {/* Calibration Time (24-Hour Railway Time like 13:30) */}
        <div>
          <label
            htmlFor={`cal-time-${draft.localId}`}
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            Calibration Time (Railway 24h){' '}
            <span className="text-red-800">*</span>
          </label>
          <RailwayTimeInput
            id={`cal-time-${draft.localId}`}
            value={draft.calibrationTime}
            disabled={disabled}
            hasError={Boolean(errors?.calibrationTime)}
            onChange={(val) =>
              onUpdate(draft.localId, { calibrationTime: val })
            }
          />
          {errors?.calibrationTime ? (
            <p className="mt-1 text-xs text-red-800">
              {errors.calibrationTime}
            </p>
          ) : (
            <p className="mt-1 text-[11px] text-slate-400">
              24-hour railway format, e.g. 13:30
            </p>
          )}
        </div>

        {/* Box Number / Bag Number */}
        <div>
          <label
            htmlFor={`box-${draft.localId}`}
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            Box Number / Bag Number <span className="text-red-800">*</span>
          </label>
          <input
            id={`box-${draft.localId}`}
            type="text"
            disabled={disabled}
            placeholder="e.g. BOX-04 or BAG-12"
            value={draft.boxNumber}
            onChange={(e) =>
              onUpdate(draft.localId, { boxNumber: e.target.value })
            }
            className={`w-full h-10 px-3 text-sm bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-red-800/20 ${
              errors?.boxNumber
                ? 'border-red-800 focus:border-red-900'
                : 'border-slate-300 focus:border-red-800'
            }`}
          />
          {errors?.boxNumber && (
            <p className="mt-1 text-xs text-red-800">{errors.boxNumber}</p>
          )}
        </div>

        {/* Container Number / Bullets Number */}
        <div>
          <label
            htmlFor={`container-${draft.localId}`}
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            Container Number / Bullets Number{' '}
            <span className="text-red-800">*</span>
          </label>
          <input
            id={`container-${draft.localId}`}
            type="text"
            disabled={disabled}
            placeholder="e.g. CNT-18 / B-02"
            value={draft.containerBulletsNumber}
            onChange={(e) =>
              onUpdate(draft.localId, {
                containerBulletsNumber: e.target.value,
              })
            }
            className={`w-full h-10 px-3 text-sm bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-red-800/20 ${
              errors?.containerBulletsNumber
                ? 'border-red-800 focus:border-red-900'
                : 'border-slate-300 focus:border-red-800'
            }`}
          />
          {errors?.containerBulletsNumber && (
            <p className="mt-1 text-xs text-red-800">
              {errors.containerBulletsNumber}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
