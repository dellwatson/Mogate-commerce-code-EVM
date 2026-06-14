import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Address } from "viem";
import jsQR from "jsqr";
import {
  type PaymentCodeEnvelope,
  decodePaymentCode,
  isExpired,
  isLockedRecipient,
  validatePaymentCodeEnvelope,
} from "@mogate/programmable-payment-sdk/payment-code";
import { PaymentCodeQr } from "@mogate/programmable-payment-ui";
import "./styles.css";

const env = import.meta as ImportMeta & {
  env?: Record<string, string | undefined>;
};

type ApiResult<T = unknown> = {
  ok: boolean;
  message?: string;
  txHash?: string;
  data?: T;
};

type ValidationData = {
  tokenId: string;
  collection: Address;
  owner: Address;
  holderMatchesOwner: boolean;
  recipientMatchesRequest?: boolean;
  holderSignatureCheck?: {
    ok: boolean;
    holder?: Address;
    recovered?: Address;
    message: string;
  };
  recipientMode: "locked" | "free";
  recipient: string;
  consumed?: boolean | string;
  metadataUri?: string;
  metadata?: {
    name?: string;
    description?: string;
    image?: string;
    value?: string;
    currency?: string;
    giftcard_type?: string;
  };
  giftcard?: {
    productType: string;
    brandId: string;
    brandName: string;
    category: string;
    currency: string;
    creditAmount?: number;
    provider: string;
    image: string;
  };
  merchantValidation?: {
    ok: boolean;
    merchant: string;
    acceptedBrandId: string;
    acceptedBrandName: string;
    requiredCurrency: string;
    requiredAmount: number;
    giftcardValue?: number;
    appliedAmount?: number;
    remainingAmount?: number;
    coversFullAmount?: boolean;
    message: string;
    failures: string[];
  };
  funded?: {
    nativeBalanceWei?: string;
    gasReserveWei?: string;
  };
};

const checkout_config = {
  merchantName: "Starbucks Coffee",
  orderId: "SBX-ORDER-1007",
  requestedRecipient: "0xb82C17d56dEd14A8ebbf58268140e51c46B88234" as Address,
  currency: "USD",
  acceptedGiftcard: {
    brandId: "379",
    brandName: "Starbucks",
    minValue: 40,
  },
  items: [
    { label: "Starbucks coffee card payment", amount: 40 },
  ],
  tax: 0,
  serviceFee: 0,
};

function App() {
  const [code, setCode] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [validation, setValidation] =
    useState<ApiResult<ValidationData> | null>(null);
  const [validatedCode, setValidatedCode] = useState("");
  const [consumedTx, setConsumedTx] = useState("");
  const [showSuccessDialog, setShowSuccessDialog] = useState(false);
  const [requestCode, setRequestCode] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const decoded = useMemo(() => {
    if (!code.trim()) return null;
    try {
      const envelope = decodePaymentCode(code.trim());
      validatePaymentCodeEnvelope(envelope);
      return envelope;
    } catch {
      return null;
    }
  }, [code]);

  const localProblem = useMemo(() => {
    if (!code.trim()) return "";
    if (!decoded) return "Invalid Mogate payment code";
    try {
      validatePaymentCodeEnvelope(decoded);
      return "";
    } catch (error) {
      return error instanceof Error
        ? error.message
        : "Invalid Mogate payment code";
    }
  }, [code, decoded]);

  const subtotal = checkout_config.items.reduce(
    (sum, item) => sum + item.amount,
    0,
  );
  const total = subtotal + checkout_config.tax + checkout_config.serviceFee;
  const currentCode = code.trim();
  const acceptedValidation =
    Boolean(validation?.ok) &&
    validatedCode === currentCode &&
    Boolean(validation?.data?.merchantValidation?.ok);
  const appliedDiscount = acceptedValidation
    ? (validation?.data?.merchantValidation?.appliedAmount ??
        Math.min(total, validation?.data?.giftcard?.creditAmount ?? total))
    : 0;
  const remainingDue = acceptedValidation
    ? (validation?.data?.merchantValidation?.remainingAmount ??
        Math.max(0, total - appliedDiscount))
    : total;

  useEffect(() => {
    setRequestCode(
      JSON.stringify({
        type: "mogate-payment-request",
        status: "TBC",
        orderId: checkout_config.orderId,
        merchant: checkout_config.merchantName,
        requestedRecipient: checkout_config.requestedRecipient,
        total,
        currency: checkout_config.currency,
        acceptedGiftcard: checkout_config.acceptedGiftcard,
      }),
    );
  }, [total]);

  async function callApi<T>(path: string): Promise<ApiResult<T>> {
    if (!decoded) {
      throw new Error("Paste or scan a valid Mogate payment code first");
    }

    const response = await fetch(path, {
      body: JSON.stringify({
        code: code.trim(),
        checkout: {
          ...checkout_config,
          total,
        },
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });

    return (await response.json()) as ApiResult<T>;
  }

  async function validateCode() {
    setBusy(true);
    setStatus("");
    setValidation(null);
    setValidatedCode("");
    setConsumedTx("");

    try {
      const result = await callApi<ValidationData>("/api/validate");
      setValidation(result);
      setValidatedCode(code.trim());
      setStatus(
        result.message ?? (result.ok ? "Giftcard loaded" : "Validation failed"),
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Validation failed");
    } finally {
      setBusy(false);
    }
  }

  async function consumeCode() {
    if (!acceptedValidation) {
      setStatus("Validate this exact payment code as a Starbucks giftcard before paying.");
      return;
    }

    setBusy(true);
    setStatus("");

    try {
      const result = await callApi<ValidationData>("/api/consume");
      setStatus(
        result.message ?? (result.ok ? "Payment submitted" : "Consume failed"),
      );
      setConsumedTx(result.txHash ?? "");
      setShowSuccessDialog(Boolean(result.ok));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Consume failed");
    } finally {
      setBusy(false);
    }
  }

  async function scanUploadedQr(file: File | undefined) {
    if (!file) return;
    setStatus("");

    try {
      const bitmap = await createImageBitmap(file);
      try {
        const rawValue =
          (await scanWithBarcodeDetector(bitmap)) ?? scanWithJsQr(bitmap);
        if (!rawValue) throw new Error("No QR code found in image");

        setCode(normalizeScannedCode(rawValue));
        setValidation(null);
        setValidatedCode("");
        setConsumedTx("");
        setStatus("QR code scanned");
      } finally {
        bitmap.close();
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "QR scan failed");
    }
  }

  return (
    <main className="checkout-shell">
      <section className="checkout-head">
        <div>
          <p className="eyebrow">Merchant app</p>
          <h1>{checkout_config.merchantName}</h1>
          <p>
            Walletless checkout. The backend holds the merchant executor key and
            consumes through the Mogate SDK.
          </p>
        </div>
        <span className="badge">SSR/server consume ready</span>
      </section>

      <div className="checkout-grid">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Price summary</h2>
              <p>Accepts Starbucks giftcards only.</p>
            </div>
            <strong>{formatMoney(total)}</strong>
          </div>

          <div className="price-list">
            {checkout_config.items.map((item) => (
              <div className="price-row" key={item.label}>
                <span>{item.label}</span>
                <strong>{formatMoney(item.amount)}</strong>
              </div>
            ))}
            <div className="price-row">
              <span>Tax</span>
              <strong>{formatMoney(checkout_config.tax)}</strong>
            </div>
            <div className="price-row">
              <span>Service fee</span>
              <strong>{formatMoney(checkout_config.serviceFee)}</strong>
            </div>
            <div className="price-row deduction">
              <span>Mogate giftcard applied</span>
              <strong>-{formatMoney(appliedDiscount)}</strong>
            </div>
            <div className="price-row total">
              <span>Amount due</span>
              <strong>{formatMoney(remainingDue)}</strong>
            </div>
          </div>

          <div className="request-box">
            <div>
              <strong>Request QR</strong>
              <span>Starbucks checkout request for app-to-app handoff.</span>
            </div>
            <PaymentCodeQr value={requestCode} size={140} />
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Receive payment code</h2>
              <p>Paste a code or upload a QR screenshot.</p>
            </div>
          </div>

          <label className="field">
            <span>Programmable payment code</span>
            <textarea
              autoComplete="off"
              onChange={(event) => {
                setCode(event.target.value);
                setValidation(null);
                setValidatedCode("");
                setConsumedTx("");
              }}
              placeholder="arb:MGPC1:..."
              spellCheck={false}
              value={code}
            />
          </label>

          <div className="button-row">
            <button
              className="secondary-button"
              onClick={() => fileInputRef.current?.click()}
              type="button"
            >
              Upload QR
            </button>
            <input
              accept="image/*"
              className="hidden-input"
              ref={fileInputRef}
              type="file"
              onChange={(event) => scanUploadedQr(event.target.files?.[0])}
            />
            <button
              className="secondary-button"
              disabled={!decoded || busy}
              onClick={validateCode}
              type="button"
            >
              Validate
            </button>
            <button
              className="primary-button"
              disabled={!decoded || busy || Boolean(localProblem) || !acceptedValidation}
              onClick={consumeCode}
              type="button"
            >
              Pay
            </button>
          </div>

          {localProblem ? <p className="problem-line">{localProblem}</p> : null}
          {status ? <p className="inline-status">{status}</p> : null}
          {consumedTx ? (
            <p className="inline-status">Tx: {consumedTx}</p>
          ) : null}
        </section>
      </div>

      <section className="details-grid">
        <DecodedPanel code={code.trim()} envelope={decoded} />
        <ValidationPanel validation={validation} />
      </section>

      <SuccessDialog
        open={showSuccessDialog}
        txHash={consumedTx}
        appliedAmount={appliedDiscount}
        remainingAmount={remainingDue}
        onClose={() => setShowSuccessDialog(false)}
      />
    </main>
  );
}

function DecodedPanel({
  code,
  envelope,
}: {
  code: string;
  envelope: PaymentCodeEnvelope | null;
}) {
  if (!envelope) {
    return (
      <section className="panel empty-panel">
        <strong>No payment code loaded</strong>
        <span>
          Paste a code or upload a QR screenshot to preview token details.
        </span>
      </section>
    );
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Code detail</h2>
          <p>
            {isLockedRecipient(envelope.intent)
              ? "Locked recipient"
              : "Free/unlocked recipient"}
          </p>
        </div>
        <PaymentCodeQr value={code} size={176} />
      </div>
      <dl className="detail-list">
        <Row label="Network" value={envelope.network} />
        <Row label="Collection" value={envelope.intent.collection} />
        <Row label="Token ID" value={envelope.intent.tokenId.toString()} />
        <Row label="Holder" value={envelope.intent.holder} />
        <Row
          label="Recipient"
          value={
            isLockedRecipient(envelope.intent)
              ? envelope.intent.recipient
              : "free: executor receives"
          }
        />
        <Row label="Expiry" value={expiryLabel(envelope)} />
        <Row
          label="Sponsor mode"
          value={envelope.intent.sponsorMode.toString()}
        />
      </dl>
    </section>
  );
}

function ValidationPanel({
  validation,
}: {
  validation: ApiResult<ValidationData> | null;
}) {
  if (!validation) {
    return (
      <section className="panel empty-panel">
        <strong>Validation not run</strong>
        <span>
          Validation loads owner, metadata, consumed state, and funded/gas info
          when available.
        </span>
      </section>
    );
  }

  if (!validation.ok) {
    return (
      <RejectedValidationPanel validation={validation} />
    );
  }

  const data = validation.data;
  if (!data) {
    return (
      <section className="panel empty-panel error">
        <strong>No validation data</strong>
        <span>The backend responded without token details.</span>
      </section>
    );
  }

  if (!data.merchantValidation?.ok || !data.giftcard?.brandId || !data.giftcard?.brandName) {
    return (
      <RejectedValidationPanel
        validation={{
          ...validation,
          ok: false,
          message:
            validation.message ??
            "Backend did not return parsed giftcard metadata. Restart merchant-server and validate again.",
        }}
      />
    );
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Giftcard loaded</h2>
          <p>{data.merchantValidation?.message ?? data.metadata?.name ?? `Token #${data.tokenId}`}</p>
        </div>
        <span
          className={
            data.holderMatchesOwner ? "status-pill ok" : "status-pill bad"
          }
        >
          {data.holderMatchesOwner ? "holder valid" : "holder mismatch"}
        </span>
      </div>
      <dl className="detail-list">
        <Row label="Owner" value={data.owner} />
        <Row label="Brand" value={data.giftcard?.brandName ?? "TBC"} />
        <Row label="Brand ID" value={data.giftcard?.brandId ?? "TBC"} />
        <Row label="Recipient mode" value={data.recipientMode} />
        <Row label="Recipient" value={data.recipient} />
        <Row label="Consumed" value={String(data.consumed ?? "TBC")} />
        <Row label="Metadata URI" value={data.metadataUri ?? "none"} />
        <Row
          label="Value"
          value={formatGiftcardValue(data.giftcard)}
        />
        <Row
          label="Applied to checkout"
          value={formatMoney(data.merchantValidation?.appliedAmount ?? 0)}
        />
        <Row
          label="Remaining due"
          value={formatMoney(data.merchantValidation?.remainingAmount ?? 0)}
        />
        <Row
          label="Merchant check"
          value={
            data.merchantValidation?.coversFullAmount
              ? "accepted"
              : "accepted, partial value"
          }
        />
        <Row
          label="Funded native"
          value={data.funded?.nativeBalanceWei ?? "TBC"}
        />
        <Row label="Gas reserve" value={data.funded?.gasReserveWei ?? "TBC"} />
      </dl>
    </section>
  );
}

function RejectedValidationPanel({
  validation,
}: {
  validation: ApiResult<ValidationData>;
}) {
  return (
    <section className="panel error">
      <div className="panel-head">
        <div>
          <h2>Giftcard rejected</h2>
          <p>{validation.message ?? "Try again with a Starbucks giftcard."}</p>
        </div>
        <span className="status-pill bad">not payable</span>
      </div>
      {validation.data ? (
        <dl className="detail-list">
          <Row label="Detected brand" value={validation.data.giftcard?.brandName || "missing"} />
          <Row label="Detected brand ID" value={validation.data.giftcard?.brandId || "missing"} />
          <Row
            label="Detected value"
            value={formatGiftcardValue(validation.data.giftcard)}
          />
          <Row
            label="Required"
            value={`${validation.data.merchantValidation?.acceptedBrandName ?? "Starbucks"} ${formatMoney(validation.data.merchantValidation?.requiredAmount ?? 40)}`}
          />
          <Row label="Metadata URI" value={validation.data.metadataUri ?? "none"} />
        </dl>
      ) : null}
    </section>
  );
}

function SuccessDialog({
  open,
  txHash,
  appliedAmount,
  remainingAmount,
  onClose,
}: {
  open: boolean;
  txHash: string;
  appliedAmount: number;
  remainingAmount: number;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  return (
    <div className="dialog-backdrop" role="presentation">
      <section
        aria-labelledby="success-title"
        aria-modal="true"
        className="success-dialog"
        role="dialog"
      >
        <div>
          <p className="eyebrow">Payment consumed</p>
          <h2 id="success-title">Giftcard applied</h2>
          <p>
            The giftcard NFT applied {formatMoney(appliedAmount)} and moved to
            the merchant recipient.
            {remainingAmount > 0
              ? ` ${formatMoney(remainingAmount)} remains for the merchant checkout to handle.`
              : ""}
          </p>
        </div>
        {txHash ? (
          <div className="tx-box">
            <span>Transaction</span>
            <code>{txHash}</code>
          </div>
        ) : null}
        <button className="primary-button" onClick={onClose} type="button">
          Done
        </button>
      </section>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="detail-row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function expiryLabel(envelope: PaymentCodeEnvelope) {
  if (envelope.intent.expiry === 0n) return "None";
  const date = new Date(Number(envelope.intent.expiry) * 1000);
  return `${date.toLocaleString()}${isExpired(envelope.intent) ? " expired" : ""}`;
}

function formatMoney(amount: number) {
  return new Intl.NumberFormat("en-US", {
    currency: checkout_config.currency,
    style: "currency",
  }).format(amount);
}

function formatGiftcardValue(giftcard: ValidationData["giftcard"] | undefined) {
  if (!giftcard || typeof giftcard.creditAmount !== "number") return "TBC";
  return `${formatMoney(giftcard.creditAmount)} ${giftcard.currency}`.trim();
}

async function scanWithBarcodeDetector(bitmap: ImageBitmap) {
  const Detector = (
    window as unknown as {
      BarcodeDetector?: new (options: { formats: string[] }) => {
        detect: (
          image: ImageBitmap,
        ) => Promise<Array<{ rawValue: string }>>;
      };
    }
  ).BarcodeDetector;

  if (!Detector) return undefined;

  try {
    const detector = new Detector({ formats: ["qr_code"] });
    const [first] = await detector.detect(bitmap);
    return first?.rawValue;
  } catch {
    return undefined;
  }
}

function scanWithJsQr(bitmap: ImageBitmap) {
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return undefined;

  context.drawImage(bitmap, 0, 0);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const result = jsQR(image.data, image.width, image.height, {
    inversionAttempts: "attemptBoth",
  });
  return result?.data;
}

function normalizeScannedCode(value: string) {
  return value.trim().replace(/\s+/g, "");
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
