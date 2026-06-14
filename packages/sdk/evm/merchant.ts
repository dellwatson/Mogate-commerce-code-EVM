import {
  type PaymentCodeEnvelope,
  decodePaymentCode,
  encodePaymentCodePackageBytes,
  paymentCodeExecutionFunction,
  validatePaymentCodeEnvelope,
} from '@mogate/programmable-payment-core/evm';

export type MerchantPaymentCodeExecution = {
  envelope: PaymentCodeEnvelope;
  functionName: ReturnType<typeof paymentCodeExecutionFunction>;
  paymentCodePackage: `0x${string}`;
};

export function decodeAndValidateMerchantPaymentCode(
  code: string,
  expectedNetwork?: string | readonly string[],
): PaymentCodeEnvelope {
  const envelope = decodePaymentCode(code.trim());
  validatePaymentCodeEnvelope(envelope, expectedNetwork);
  return envelope;
}

export function buildMerchantPaymentCodeExecution(
  envelope: PaymentCodeEnvelope,
): MerchantPaymentCodeExecution {
  return {
    envelope,
    functionName: paymentCodeExecutionFunction(envelope),
    paymentCodePackage: encodePaymentCodePackageBytes(envelope),
  };
}
