import { useEffect, useState } from 'react';
import * as QRCode from 'qrcode';

export type PaymentCodeQrProps = {
  value: string;
  size?: number;
  className?: string;
};

export function PaymentCodeQr({ value, size = 192, className }: PaymentCodeQrProps) {
  const [src, setSrc] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function renderQr() {
      if (!value) {
        setSrc('');
        return;
      }

      const dataUrl = await QRCode.toDataURL(value, {
        width: size,
        margin: 2,
        errorCorrectionLevel: 'L',
      });

      if (!cancelled) setSrc(dataUrl);
    }

    renderQr().catch(() => {
      if (!cancelled) setSrc('');
    });

    return () => {
      cancelled = true;
    };
  }, [size, value]);

  if (!src) return null;

  return (
    <img
      alt="Mogate payment code QR"
      className={className}
      height={size}
      src={src}
      style={{
        border: '1px solid #d7dce2',
        borderRadius: 8,
        display: 'block',
        height: size,
        width: size,
      }}
      width={size}
    />
  );
}
