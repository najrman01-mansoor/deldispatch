import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Loader2,
  MapPin,
  Paperclip,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Webhook,
} from 'lucide-react';
import {
  ClientOrderDraft,
  CommonDispatchDraft,
  DispatchWithClients,
  MasterDataBundle,
  PRODUCT_OPTIONS,
  ProductName,
  SheetsWorkspaceConfig,
  TransportMode,
} from '../types/dispatch';
import { SearchableOption, SearchableSelect } from './SearchableSelect';
import { ClientCardErrors, ClientOrderCard } from './ClientOrderCard';
import { isValidRailwayTime } from './RailwayTimeInput';
import {
  submitDispatchToSheets,
  uploadConsignmentImage,
} from '../services/googleSheetsDrive';
import { saveDispatchToFirestore } from '../services/firestoreService';
import { getCurrentUser, retryAnonymousSession } from '../services/googleAuth';
import { compressImageToDataUrl } from '../utils/imageCompression';
import {
  syncDispatchViaAppsScript,
  triggerN8nWebhook,
  WebhookTriggerResult,
} from '../services/webhookService';
import { getIstDateInputValue, getIstIsoString } from '../utils/istTime';
import {
  resolveDeviceLocationLabel,
  stampConsignmentPhoto,
} from '../utils/photoWatermark';

interface NewDispatchViewProps {
  token: string | null;
  operatorName: string;
  config: SheetsWorkspaceConfig;
  masterData: MasterDataBundle;
  existingDispatchIds: string[];
  dispatchStorageReady: boolean;
  onDispatchCreated: (created: DispatchWithClients) => void;
  onViewDispatchDetail: (dispatchId: string) => void;
}

const ACCEPTED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);
const MAX_IMAGE_BYTES = 25 * 1024 * 1024; // 25 MB raw camera capture

function getTodayIso(): string {
  return getIstDateInputValue();
}

function createEmptyCommonDraft(): CommonDispatchDraft {
  return {
    dispatchDate: getTodayIso(),
    driverName: '',
    vehicleNumber: '',
    routeName: '',
    productName: '',
    customProductName: '',
    transportMode: '',
    imageFile: null,
    imagePreviewUrl: null,
    uploadProgress: 0,
    uploadStatus: 'idle',
  };
}

function createEmptyClientDraft(): ClientOrderDraft {
  return {
    localId:
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `client-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    clientName: '',
    orderQuantity: '',
    unit: 'mCi',
    calibrationTime: '',
    boxNumber: '',
    containerBulletsNumber: '',
  };
}

export const NewDispatchView: React.FC<NewDispatchViewProps> = ({
  token,
  operatorName,
  config,
  masterData,
  existingDispatchIds,
  dispatchStorageReady,
  onDispatchCreated,
  onViewDispatchDetail,
}) => {
  const submittingLockRef = useRef(false);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const locationPromiseRef = useRef<Promise<string> | null>(null);

  const [common, setCommon] = useState<CommonDispatchDraft>(() =>
    createEmptyCommonDraft()
  );
  const [clients, setClients] = useState<ClientOrderDraft[]>(() => [
    createEmptyClientDraft(),
  ]);

  const [commonErrors, setCommonErrors] = useState<
    Partial<Record<keyof CommonDispatchDraft, string>>
  >({});
  const [clientErrors, setClientErrors] = useState<
    Record<string, ClientCardErrors>
  >({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPreparingPhoto, setIsPreparingPhoto] = useState(false);
  const [photoLocationLabel, setPhotoLocationLabel] = useState<string | null>(
    null
  );
  const [createdResult, setCreatedResult] =
    useState<DispatchWithClients | null>(null);
  const [webhookResult, setWebhookResult] =
    useState<WebhookTriggerResult | null>(null);

  const clientOptions = useMemo<SearchableOption[]>(
    () =>
      masterData.clients.map((c) => ({
        value: c.name,
        subtitle: [c.code, c.city].filter(Boolean).join(' · ') || undefined,
      })),
    [masterData.clients]
  );

  const vehicleOptions = useMemo<SearchableOption[]>(
    () =>
      masterData.vehicles.map((v) => ({
        value: v.vehicleNumber,
        subtitle: v.driverName || v.vehicleType || undefined,
      })),
    [masterData.vehicles]
  );

  const driverOptions = useMemo<SearchableOption[]>(
    () =>
      masterData.drivers.map((d) => ({
        value: d.driverName,
        subtitle: d.phone || undefined,
      })),
    [masterData.drivers]
  );

  const routeOptions = useMemo<SearchableOption[]>(
    () =>
      masterData.routes.map((r) => ({
        value: r.routeName,
        subtitle:
          [r.destination, r.defaultMode].filter(Boolean).join(' · ') || undefined,
      })),
    [masterData.routes]
  );

  const validClientNameSet = useMemo(
    () => new Set(masterData.clients.map((c) => c.name.toLowerCase())),
    [masterData.clients]
  );

  const validVehicleSet = useMemo(
    () => new Set(masterData.vehicles.map((v) => v.vehicleNumber.toLowerCase())),
    [masterData.vehicles]
  );

  const validRouteSet = useMemo(
    () => new Set(masterData.routes.map((r) => r.routeName.toLowerCase())),
    [masterData.routes]
  );

  const validDriverSet = useMemo(
    () => new Set(masterData.drivers.map((d) => d.driverName.toLowerCase())),
    [masterData.drivers]
  );

  const handleVehicleChange = (vehicleNumber: string) => {
    const matchedVehicle = masterData.vehicles.find(
      (v) => v.vehicleNumber.toLowerCase() === vehicleNumber.toLowerCase()
    );
    setCommon((prev) => ({
      ...prev,
      vehicleNumber,
      driverName:
        !prev.driverName && matchedVehicle?.driverName
          ? matchedVehicle.driverName
          : prev.driverName,
    }));
    setCommonErrors((prev) => ({ ...prev, vehicleNumber: undefined }));
  };

  const prefetchLocation = () => {
    locationPromiseRef.current = resolveDeviceLocationLabel();
  };

  const handleOpenCamera = () => {
    prefetchLocation();
    cameraInputRef.current?.click();
  };

  const handleOpenAttachment = () => {
    prefetchLocation();
    fileInputRef.current?.click();
  };

  const handleCommonImageChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const mime = file.type.toLowerCase();
    const looksLikeImage =
      !mime || mime.startsWith('image/') || ACCEPTED_MIME_TYPES.has(mime);
    if (!looksLikeImage) {
      setCommon((prev) => ({
        ...prev,
        uploadStatus: 'error',
        uploadError:
          'Unsupported format. Please capture a photo or choose JPG, JPEG, PNG, or WEBP.',
      }));
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setCommon((prev) => ({
        ...prev,
        uploadStatus: 'error',
        uploadError:
          'Image exceeds 25 MB limit. Please capture or choose a smaller image.',
      }));
      return;
    }

    setIsPreparingPhoto(true);
    setCommonErrors((prev) => ({ ...prev, imageFile: undefined }));

    try {
      const locationText = await (
        locationPromiseRef.current || resolveDeviceLocationLabel()
      );
      locationPromiseRef.current = null;

      const capturedAtIso = getIstIsoString();
      const stampedFile = await stampConsignmentPhoto(file, {
        dispatchDate: common.dispatchDate,
        capturedAtIso,
        locationText,
      });

      if (common.imagePreviewUrl) {
        URL.revokeObjectURL(common.imagePreviewUrl);
      }
      const previewUrl = URL.createObjectURL(stampedFile);
      setPhotoLocationLabel(locationText);
      setCommon((prev) => ({
        ...prev,
        imageFile: stampedFile,
        imagePreviewUrl: previewUrl,
        uploadProgress: 0,
        uploadStatus: 'idle',
        uploadError: undefined,
        uploadedFileId: undefined,
        uploadedFileUrl: undefined,
      }));
    } catch {
      if (common.imagePreviewUrl) {
        URL.revokeObjectURL(common.imagePreviewUrl);
      }
      const previewUrl = URL.createObjectURL(file);
      setPhotoLocationLabel(null);
      setCommon((prev) => ({
        ...prev,
        imageFile: file,
        imagePreviewUrl: previewUrl,
        uploadProgress: 0,
        uploadStatus: 'idle',
        uploadError: undefined,
        uploadedFileId: undefined,
        uploadedFileUrl: undefined,
      }));
    } finally {
      setIsPreparingPhoto(false);
    }
  };

  const handleRemoveCommonImage = () => {
    if (common.imagePreviewUrl) {
      URL.revokeObjectURL(common.imagePreviewUrl);
    }
    setPhotoLocationLabel(null);
    setCommon((prev) => ({
      ...prev,
      imageFile: null,
      imagePreviewUrl: null,
      uploadProgress: 0,
      uploadStatus: 'idle',
      uploadError: undefined,
      uploadedFileId: undefined,
      uploadedFileUrl: undefined,
    }));
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleUpdateClient = (
    localId: string,
    patch: Partial<ClientOrderDraft>
  ) => {
    setClients((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, ...patch } : item
      )
    );
    setClientErrors((prev) => {
      if (!prev[localId]) return prev;
      const next = { ...prev };
      const cardErr = { ...next[localId] };
      if ('clientName' in patch) delete cardErr.clientName;
      if ('orderQuantity' in patch) delete cardErr.orderQuantity;
      if ('calibrationTime' in patch) delete cardErr.calibrationTime;
      if ('boxNumber' in patch) delete cardErr.boxNumber;
      if ('containerBulletsNumber' in patch) delete cardErr.containerBulletsNumber;
      next[localId] = cardErr;
      return next;
    });
  };

  const handleAddClientAfter = (afterLocalId?: string) => {
    const fresh = createEmptyClientDraft();
    setClients((prev) => {
      if (!afterLocalId) return [...prev, fresh];
      const idx = prev.findIndex((c) => c.localId === afterLocalId);
      if (idx === -1) return [...prev, fresh];
      const copy = [...prev];
      copy.splice(idx + 1, 0, fresh);
      return copy;
    });
  };

  const handleRemoveClient = (localId: string) => {
    setClients((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((c) => c.localId !== localId);
    });
    setClientErrors((prev) => {
      const next = { ...prev };
      delete next[localId];
      return next;
    });
  };

  const orderTotals = useMemo(() => {
    let totalMci = 0;
    let totalDose = 0;
    for (const c of clients) {
      const q = parseFloat(c.orderQuantity);
      if (!Number.isNaN(q) && q > 0) {
        if (c.unit === 'mCi') totalMci += q;
        else totalDose += q;
      }
    }
    return { totalMci, totalDose };
  }, [clients]);

  const validateAll = (): boolean => {
    const cErrors: Partial<Record<keyof CommonDispatchDraft, string>> = {};
    if (!common.dispatchDate) {
      cErrors.dispatchDate = 'Dispatch date is required.';
    }
    if (
      !common.driverName.trim() ||
      (validDriverSet.size > 0 &&
        !validDriverSet.has(common.driverName.toLowerCase()))
    ) {
      cErrors.driverName =
        validDriverSet.size > 0
          ? 'Select a valid driver from Master Data.'
          : 'Enter driver name.';
    }
    if (
      !common.vehicleNumber.trim() ||
      (validVehicleSet.size > 0 &&
        !validVehicleSet.has(common.vehicleNumber.toLowerCase()))
    ) {
      cErrors.vehicleNumber =
        validVehicleSet.size > 0
          ? 'Select a valid vehicle from Vehicle Master.'
          : 'Enter vehicle number.';
    }
    if (
      !common.routeName.trim() ||
      (validRouteSet.size > 0 &&
        !validRouteSet.has(common.routeName.toLowerCase()))
    ) {
      cErrors.routeName =
        validRouteSet.size > 0
          ? 'Select a valid route from Route Master.'
          : 'Enter route / destination name.';
    }
    if (!common.productName) {
      cErrors.productName = 'Select a product.';
    } else if (
      common.productName === 'Other' &&
      !common.customProductName.trim()
    ) {
      cErrors.customProductName = 'Specify the product name.';
    }
    if (!common.transportMode) {
      cErrors.transportMode = 'Select transport mode.';
    }
    if (!common.imageFile && !common.uploadedFileId) {
      cErrors.imageFile = 'Upload a consignment picture for this dispatch.';
    }

    const cardErrs: Record<string, ClientCardErrors> = {};
    let hasCardError = false;
    let firstInvalidCardId: string | null = null;

    for (const c of clients) {
      const err: ClientCardErrors = {};
      if (
        !c.clientName.trim() ||
        (validClientNameSet.size > 0 &&
          !validClientNameSet.has(c.clientName.toLowerCase()))
      ) {
        err.clientName =
          validClientNameSet.size > 0
            ? 'Select a valid client from Client Master.'
            : 'Enter client name.';
      }
      const qty = parseFloat(c.orderQuantity);
      if (!c.orderQuantity || Number.isNaN(qty) || qty <= 0) {
        err.orderQuantity = 'Enter a quantity greater than 0.';
      }
      if (!c.calibrationTime.trim()) {
        err.calibrationTime = 'Calibration time is required (24h, e.g. 13:30).';
      } else if (!isValidRailwayTime(c.calibrationTime)) {
        err.calibrationTime =
          'Enter valid 24-hour railway time between 00:00 and 23:59 (e.g. 13:30).';
      }
      if (!c.boxNumber.trim()) {
        err.boxNumber = 'Box / Bag number is required.';
      }
      if (!c.containerBulletsNumber.trim()) {
        err.containerBulletsNumber = 'Container / Bullets number is required.';
      }

      if (Object.keys(err).length > 0) {
        hasCardError = true;
        cardErrs[c.localId] = err;
        if (!firstInvalidCardId) firstInvalidCardId = c.localId;
      }
    }

    setCommonErrors(cErrors);
    setClientErrors(cardErrs);

    if (Object.keys(cErrors).length > 0) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return false;
    }
    if (hasCardError && firstInvalidCardId) {
      document
        .getElementById(`client-card-${firstInvalidCardId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return false;
    }

    return clients.length > 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingLockRef.current || isSubmitting) return;
    setSubmitError(null);

    if (!validateAll()) {
      setSubmitError(
        'Please fix the highlighted validation fields before submitting.'
      );
      return;
    }

    if (!getCurrentUser()) {
      try {
        await retryAnonymousSession();
      } catch (authErr) {
        setSubmitError(
          authErr instanceof Error
            ? authErr.message
            : 'Database session is not enabled yet in Firebase Console.'
        );
        return;
      }
    }

    submittingLockRef.current = true;
    setIsSubmitting(true);

    try {
      let commonWithUpload: CommonDispatchDraft = { ...common };
      let compressedForDb:
        | {
            fileName: string;
            mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
            dataUrl: string;
          }
        | undefined;

      if (commonWithUpload.imageFile) {
        setCommon((prev) => ({
          ...prev,
          uploadStatus: 'uploading',
          uploadProgress: 15,
          uploadError: undefined,
        }));

        const safeRouteSlug = commonWithUpload.routeName
          .replace(/[^a-zA-Z0-9]+/g, '_')
          .slice(0, 32);
        const safeVehicleSlug = commonWithUpload.vehicleNumber
          .replace(/[^a-zA-Z0-9]+/g, '_')
          .slice(0, 24);
        const ext = commonWithUpload.imageFile.name.split('.').pop() || 'jpg';
        const targetFileName = `${commonWithUpload.dispatchDate}_${safeVehicleSlug}_${safeRouteSlug}.${ext}`;

        try {
          const compressed = await compressImageToDataUrl(
            commonWithUpload.imageFile,
            targetFileName
          );
          compressedForDb = compressed;
          setCommon((prev) => ({ ...prev, uploadProgress: 50 }));

          // Optional Drive upload when owner Workspace OAuth token is connected
          if (token && !commonWithUpload.uploadedFileId) {
            try {
              const uploaded = await uploadConsignmentImage(
                token,
                commonWithUpload.imageFile,
                config.driveFolderId,
                targetFileName,
                (pct) => {
                  const mapped = 50 + Math.round(pct * 0.45);
                  setCommon((prev) => ({ ...prev, uploadProgress: mapped }));
                }
              );
              commonWithUpload = {
                ...commonWithUpload,
                uploadedFileId: uploaded.fileId,
                uploadedFileUrl: uploaded.webViewLink,
              };
            } catch (driveErr) {
              console.warn('Optional Drive image upload skipped:', driveErr);
            }
          }

          commonWithUpload = {
            ...commonWithUpload,
            uploadStatus: 'uploaded',
            uploadProgress: 100,
          };
          setCommon(commonWithUpload);
        } catch (uploadErr) {
          const msg =
            uploadErr instanceof Error
              ? uploadErr.message
              : 'Image preparation failed';
          setCommon((prev) => ({
            ...prev,
            uploadStatus: 'error',
            uploadError: msg,
          }));
          throw new Error(`Consignment Picture: ${msg}`);
        }
      }

      // 1. Primary save to defined Firestore database (includes compressed photo)
      const saved = await saveDispatchToFirestore(
        commonWithUpload,
        clients,
        operatorName,
        undefined,
        existingDispatchIds,
        compressedForDb
      );

      // 2. Mirror to Google Sheets directly (OAuth token when Admin, or Apps Script Web App on Staff Link)
      if (token && dispatchStorageReady && config.dispatchSpreadsheetId) {
        try {
          await submitDispatchToSheets(
            token,
            config,
            commonWithUpload,
            clients,
            operatorName,
            saved.master.dispatchId
          );
        } catch (sheetErr) {
          console.warn('Google Sheets mirror skipped or failed:', sheetErr);
        }
      } else if (config.appsScriptUrl) {
        try {
          await syncDispatchViaAppsScript(
            config.appsScriptUrl,
            config,
            'dispatch.created',
            saved
          );
        } catch (appsErr) {
          console.warn('Apps Script sheet sync skipped or failed:', appsErr);
        }
      }

      // 3. Forward payload to n8n webhook
      if (config.n8nWebhookEnabled && config.n8nWebhookUrl) {
        const hookRes = await triggerN8nWebhook(
          config.n8nWebhookUrl,
          'dispatch.created',
          saved
        );
        setWebhookResult(hookRes);
      } else {
        setWebhookResult(null);
      }

      setCreatedResult(saved);
      onDispatchCreated(saved);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Failed to save dispatch. No duplicate dispatch was created.'
      );
    } finally {
      submittingLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleResetForNewDispatch = () => {
    if (common.imagePreviewUrl) {
      URL.revokeObjectURL(common.imagePreviewUrl);
    }
    setPhotoLocationLabel(null);
    setCommon(createEmptyCommonDraft());
    setClients([createEmptyClientDraft()]);
    setCommonErrors({});
    setClientErrors({});
    setSubmitError(null);
    setCreatedResult(null);
    setWebhookResult(null);
  };

  if (createdResult) {
    return (
      <div className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-xl p-8 text-center">
        <div className="w-14 h-14 rounded-full bg-red-50 text-red-800 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-8 h-8" />
        </div>
        <h2 className="mt-4 text-xl font-bold text-slate-900">
          Dispatch Saved Successfully
        </h2>
        <p className="mt-1.5 text-sm text-slate-600">
          Common route record, consignment image, and{' '}
          {createdResult.clients.length} client order
          {createdResult.clients.length === 1 ? '' : 's'} saved to database.
        </p>

        <div className="mt-6 p-4 bg-red-50/40 border border-red-200 rounded-lg inline-block min-w-[260px]">
          <div className="text-xs text-slate-500 inline-flex items-center justify-center gap-1.5">
            {webhookResult?.ok && (
              <Webhook
                className="w-4 h-4 text-emerald-600 shrink-0"
                aria-label="Webhook delivered"
              />
            )}
            <span>Generated Dispatch ID</span>
          </div>
          <div className="mt-1 text-2xl font-mono font-bold text-red-800 tabular-nums">
            {createdResult.master.dispatchId}
          </div>
          <div className="mt-2 text-xs text-slate-600">
            {createdResult.master.dispatchDate} · {createdResult.master.routeName} ·{' '}
            {createdResult.master.vehicleNumber}
          </div>
        </div>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => onViewDispatchDetail(createdResult.master.dispatchId)}
            className="px-5 py-2.5 text-sm font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors whitespace-nowrap"
          >
            View Dispatch Details
          </button>
          <button
            type="button"
            onClick={handleResetForNewDispatch}
            className="px-5 py-2.5 text-sm font-medium text-white bg-red-900 hover:bg-red-950 rounded-lg transition-colors whitespace-nowrap"
          >
            Create Another Dispatch
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      {/* Section A: Common Dispatch Information */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="pb-4 mb-5 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900">
            Common Dispatch Information
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Entered once per dispatch route · Applied across all client orders below
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {/* 1. Dispatch Date */}
          <div>
            <label
              htmlFor="dispatch-date"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Dispatch Date <span className="text-red-800">*</span>
            </label>
            <input
              id="dispatch-date"
              type="date"
              disabled={isSubmitting}
              value={common.dispatchDate}
              onChange={(e) => {
                setCommon((prev) => ({ ...prev, dispatchDate: e.target.value }));
                setCommonErrors((prev) => ({ ...prev, dispatchDate: undefined }));
              }}
              className={`w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-red-800/20 ${
                commonErrors.dispatchDate
                  ? 'border-red-800'
                  : 'border-slate-300 focus:border-red-800'
              }`}
            />
            {commonErrors.dispatchDate && (
              <p className="mt-1 text-xs text-red-800">
                {commonErrors.dispatchDate}
              </p>
            )}
          </div>

          {/* 2. Vehicle Number */}
          <div>
            <SearchableSelect
              id="vehicle-number"
              label="Vehicle Number"
              required
              placeholder={`Search ${masterData.vehicles.length} vehicles...`}
              value={common.vehicleNumber}
              onChange={handleVehicleChange}
              options={vehicleOptions}
              emptyMessage="No matching vehicle found in Vehicle Master"
              disabled={isSubmitting}
              error={commonErrors.vehicleNumber}
            />
          </div>

          {/* 3. Driver Name */}
          <div>
            <SearchableSelect
              id="driver-name"
              label="Driver Name"
              required
              placeholder={`Search ${masterData.drivers.length} drivers...`}
              value={common.driverName}
              onChange={(val) => {
                setCommon((prev) => ({ ...prev, driverName: val }));
                setCommonErrors((prev) => ({ ...prev, driverName: undefined }));
              }}
              options={driverOptions}
              emptyMessage="No matching driver found in Master Data"
              disabled={isSubmitting}
              error={commonErrors.driverName}
            />
          </div>

          {/* 4. Route Name / Destination */}
          <div>
            <SearchableSelect
              id="route-name"
              label="Route Name / Destination"
              required
              placeholder={`Search ${masterData.routes.length} routes...`}
              value={common.routeName}
              onChange={(val) => {
                setCommon((prev) => ({ ...prev, routeName: val }));
                setCommonErrors((prev) => ({ ...prev, routeName: undefined }));
              }}
              options={routeOptions}
              emptyMessage="No matching route found in Route Master"
              disabled={isSubmitting}
              error={commonErrors.routeName}
            />
          </div>

          {/* 5. Product Name */}
          <div>
            <label
              htmlFor="product-name"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Product Name <span className="text-red-800">*</span>
            </label>
            <select
              id="product-name"
              disabled={isSubmitting}
              value={common.productName}
              onChange={(e) => {
                setCommon((prev) => ({
                  ...prev,
                  productName: e.target.value as ProductName | '',
                }));
                setCommonErrors((prev) => ({ ...prev, productName: undefined }));
              }}
              className={`w-full h-10 px-3 text-sm bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-red-800/20 ${
                commonErrors.productName
                  ? 'border-red-800'
                  : 'border-slate-300 focus:border-red-800'
              }`}
            >
              <option value="">Select Radiopharmaceutical...</option>
              {PRODUCT_OPTIONS.map((prod) => (
                <option key={prod} value={prod}>
                  {prod}
                </option>
              ))}
            </select>
            {commonErrors.productName && (
              <p className="mt-1 text-xs text-red-800">
                {commonErrors.productName}
              </p>
            )}

            {common.productName === 'Other' && (
              <div className="mt-2">
                <input
                  type="text"
                  disabled={isSubmitting}
                  placeholder="Enter custom product name..."
                  value={common.customProductName}
                  onChange={(e) => {
                    setCommon((prev) => ({
                      ...prev,
                      customProductName: e.target.value,
                    }));
                    setCommonErrors((prev) => ({
                      ...prev,
                      customProductName: undefined,
                    }));
                  }}
                  className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-red-800"
                />
                {commonErrors.customProductName && (
                  <p className="mt-1 text-xs text-red-800">
                    {commonErrors.customProductName}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* 6. Transport Mode */}
          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1.5">
              Transport Mode <span className="text-red-800">*</span>
            </span>
            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg h-10">
              {(['By Road', 'By Air'] as TransportMode[]).map((mode) => {
                const active = common.transportMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                      setCommon((prev) => ({ ...prev, transportMode: mode }));
                      setCommonErrors((prev) => ({
                        ...prev,
                        transportMode: undefined,
                      }));
                    }}
                    className={`text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-red-800 text-white shadow-xs'
                        : 'bg-red-950/10 text-red-900 hover:bg-red-800 hover:text-white'
                    }`}
                  >
                    {mode}
                  </button>
                );
              })}
            </div>
            {commonErrors.transportMode && (
              <p className="mt-1 text-xs text-red-800">
                {commonErrors.transportMode}
              </p>
            )}
          </div>

          {/* 7. Single Consignment Picture Upload for Dispatch */}
          <div className="md:col-span-2 xl:col-span-3 pt-2 border-t border-slate-100">
            <span className="block text-xs font-medium text-slate-700 mb-2">
              Consignment Picture <span className="text-red-800">*</span>
              <span className="text-slate-400 font-normal ml-1.5">
                (Single consignment photo for this dispatch)
              </span>
            </span>

            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleCommonImageChange}
              className="hidden"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              onChange={handleCommonImageChange}
              className="hidden"
            />

            {!common.imagePreviewUrl ? (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={isSubmitting || isPreparingPhoto}
                  onClick={handleOpenCamera}
                  className={`w-full py-6 border-2 border-dashed rounded-xl flex flex-col sm:flex-row items-center justify-center gap-3 px-4 text-center sm:text-left transition-colors ${
                    commonErrors.imageFile || common.uploadStatus === 'error'
                      ? 'border-red-800 bg-red-50/60 hover:bg-red-50'
                      : 'border-red-800/35 bg-red-50/20 hover:bg-red-50/60 hover:border-red-800'
                  } disabled:opacity-60`}
                >
                  <div className="w-11 h-11 rounded-full bg-red-800 text-white flex items-center justify-center shrink-0">
                    {isPreparingPhoto ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Camera className="w-5 h-5" />
                    )}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-red-900">
                      {isPreparingPhoto
                        ? 'Stamping Date, Timestamp & Location...'
                        : 'Attach / Capture Consignment Photo'}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Opens phone camera · Captures high-quality photo stamped with pick date, IST timestamp & GPS location
                    </p>
                  </div>
                </button>

                <div className="flex justify-center sm:justify-start">
                  <button
                    type="button"
                    disabled={isSubmitting || isPreparingPhoto}
                    onClick={handleOpenAttachment}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-red-800 hover:text-red-950 underline underline-offset-2 disabled:opacity-50"
                  >
                    <Paperclip className="w-3.5 h-3.5" />
                    <span>Or attach photo from gallery / files</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50 flex flex-col sm:flex-row">
                <div className="sm:w-64 h-44 sm:h-44 bg-slate-100 shrink-0">
                  <img
                    src={common.imagePreviewUrl}
                    alt="Dispatch consignment preview"
                    className="w-full h-full object-cover"
                  />
                </div>

                <div className="flex-1 p-4 bg-white flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    {common.imageFile && (
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-700">
                        <span className="truncate font-semibold">
                          {common.imageFile.name}
                        </span>
                        <span className="shrink-0 font-mono tabular-nums text-slate-500">
                          {formatFileSize(common.imageFile.size)}
                        </span>
                      </div>
                    )}

                    {photoLocationLabel && (
                      <div className="flex items-start gap-1.5 text-[11px] text-slate-600">
                        <MapPin className="w-3.5 h-3.5 text-red-800 shrink-0 mt-0.5" />
                        <span>
                          Stamped with Pick Date ({common.dispatchDate}), IST Timestamp & {photoLocationLabel}
                        </span>
                      </div>
                    )}

                    {common.uploadStatus === 'uploading' && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs text-red-800 font-medium tabular-nums">
                          <span>Uploading Consignment Picture...</span>
                          <span>{common.uploadProgress}%</span>
                        </div>
                        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-red-800 transition-all duration-150"
                            style={{ width: `${common.uploadProgress}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {common.uploadStatus === 'uploaded' && (
                      <div className="flex items-center gap-1.5 text-xs text-emerald-700 font-medium">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span className="truncate">
                          {common.uploadedFileId
                            ? `Saved to database & Drive (${common.uploadedFileId})`
                            : 'Saved to database'}
                        </span>
                      </div>
                    )}

                    {common.uploadStatus === 'error' && common.uploadError && (
                      <div className="flex items-start gap-1.5 text-xs text-red-800">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{common.uploadError}</span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center gap-2.5 max-w-xs">
                      <button
                        type="button"
                        disabled={isSubmitting || isPreparingPhoto}
                        onClick={handleOpenCamera}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Retake (Camera)
                      </button>
                      <button
                        type="button"
                        disabled={isSubmitting || isPreparingPhoto}
                        onClick={handleRemoveCommonImage}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-red-900 hover:bg-red-950 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={isSubmitting || isPreparingPhoto}
                      onClick={handleOpenAttachment}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-red-800 hover:text-red-950 underline underline-offset-2 disabled:opacity-50"
                    >
                      <Paperclip className="w-3 h-3" />
                      <span>Or attach another file</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {(commonErrors.imageFile ||
              (common.uploadStatus === 'error' && !common.imagePreviewUrl)) && (
              <p className="mt-1.5 text-xs text-red-800">
                {commonErrors.imageFile || common.uploadError}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Section B: Multiple Client Orders */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Client Orders ({clients.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              Running Total: {orderTotals.totalMci.toFixed(2)} mCi ·{' '}
              {orderTotals.totalDose} Dose(s) · Each card saves independently
            </p>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => handleAddClientAfter()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Add Client
          </button>
        </div>

        <div className="space-y-4">
          {clients.map((draft, index) => (
            <ClientOrderCard
              key={draft.localId}
              index={index}
              totalCards={clients.length}
              draft={draft}
              clientOptions={clientOptions}
              errors={clientErrors[draft.localId]}
              disabled={isSubmitting}
              onUpdate={handleUpdateClient}
              onAddAfter={handleAddClientAfter}
              onRemove={handleRemoveClient}
            />
          ))}
        </div>

        <div className="flex justify-center pt-1">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => handleAddClientAfter()}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Add Another Client Order
          </button>
        </div>
      </section>

      {/* Error Summary + Submit Bar */}
      {submitError && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-800 shrink-0 mt-0.5" />
          <div className="text-sm text-red-900">{submitError}</div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-end sticky bottom-3 z-20 shadow-sm">
        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-red-800 hover:bg-red-900 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Uploading & Saving Dispatch...
            </>
          ) : (
            <>
              <Send className="w-4 h-4" />
              SUBMIT DISPATCH
            </>
          )}
        </button>
      </div>
    </form>
  );
};
