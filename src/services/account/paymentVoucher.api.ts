import { clearRequestMemo } from "../http/client";
import { DPU } from "../http/dpuEndpoints";
import { apiDate } from "../utils/date";
import { norm, rowsFrom, type Obj } from "../utils/loose";
import {
  ledgerOptions,
  toNumber,
  toRow,
  type VoucherOption,
  type VoucherRow,
} from "./voucher.common";
import {
  deleteVoucherById,
  readDpuPath,
  readVoucherList,
  saveVoucherPayload,
} from "./voucher.http";
import { getSession } from "../session";
import { listActiveHeads, listHeads } from "../master/deductionMaster.api";

export const PAYMENT_LEDGER_PATH = DPU.getAccountLedger;
export const PAYMENT_BILL_HEAD_PATH = DPU.getBillHead;
export const PAYMENT_SAVE_PATH = DPU.paymentVoucher;
export const PAYMENT_LIST_PATH = DPU.paymentVoucherList;
export const PAYMENT_DELETE_PATH = DPU.paymentVoucherDelete;


const FLAG = "PY";
const TRANSACTION_FLAG = "DR";

const stationOf = (vlcid: string): string =>
  getSession()?.stationByVlcc?.[vlcid] || vlcid;


const modeNumber = (mode: string, ledgerType?: string): number =>
  ledgerType === "1" || ledgerType === "2"
    ? Number(ledgerType)
    : mode.trim().toLowerCase() === "cash"
      ? 2
      : 1;

function learnFlags(): { flag: string; txn: string } {
  for (const r of RAW_ROWS.values()) {
    if ((deductionOf(r) ?? 0) === 0) continue;
    const get = (name: string): string => {
      const k = Object.keys(r).find((x) => norm(x) === name);
      return k === undefined || r[k] == null ? "" : String(r[k]).trim();
    };
    const flag = get("flag");
    const txn = get("transactionflag");
    if (flag && txn) return { flag, txn };
  }
  return { flag: FLAG, txn: TRANSACTION_FLAG };
}

const SAVE_PATH = PAYMENT_SAVE_PATH;

export interface PaymentVoucherInput {
  vlcid: string;
  farmerId: string;
  date: string;
  amount: string;
  deductionType: string;
  paymentMode: string;
  ledgerId: string;
  narration: string;
  
  farmerCode?: string;

  ledgerType?: string;
}

export async function getLedgers(): Promise<VoucherOption[]> {
  return ledgerOptions(rowsFrom(await readDpuPath(PAYMENT_LEDGER_PATH)));
}


const ADVANCE: VoucherOption = { value: "5000", label: "Advance" };


export async function getDeductionTypes(
  _vlcid: string,
): Promise<VoucherOption[]> {
  try {
    const heads = (await listActiveHeads()).filter((h) => h.type === "Variable");
    return heads.length
      ? heads.map((h) => ({ value: h.code, label: h.name }))
      : [ADVANCE];
  } catch {
    return [ADVANCE];
  }
}


const RAW_ROWS = new Map<string, Obj>();

const deductionOf = (r: Obj): number | null => {
  const k = Object.keys(r).find((x) => norm(x) === "deductiontype");
  if (k === undefined) return null;
  const n = Number(r[k]);
  return Number.isFinite(n) ? n : null;
};

export async function getPaymentVouchers(
  vlcid: string,
  date: string,
): Promise<VoucherRow[]> {
  const raw = rowsFrom(
    await readVoucherList("PaymentVoucherList", PAYMENT_LIST_PATH, {
      stationid: String(vlcid),
      date: apiDate(date),
    }),
  );
  for (const r of raw) {
    const k = Object.keys(r).find((x) => norm(x) === "id");
    if (k !== undefined && r[k] != null) RAW_ROWS.set(String(r[k]), r);
  }

  const mine = raw;
  const headOf = (r: Obj): string => {
    const k = Object.keys(r).find((x) => norm(x) === "headname");
    return k === undefined || r[k] == null ? "" : String(r[k]).trim();
  };


  const masterName = new Map<string, string>();
  try {
    for (const h of await listHeads()) masterName.set(h.code, h.name);
  } catch {
    
  }

  const rows = mine.map((r, i) => {
    const code = String(deductionOf(r) ?? "");
    return {
      ...toRow(r, i),
      date: toRow(r, i).date || date,
      code,
      name: headOf(r),
      _masterName: masterName.get(code) ?? "",
    };
  });

  
  const shown = new Set<string>();
  const out: VoucherRow[] = [];
  for (const row of rows) {
    const { _masterName, ...clean } = row;
    if (row.id) {
      if (shown.has(row.id)) continue;
      shown.add(row.id);
    }

    out.push({ ...clean, name: _masterName || clean.name });
  }
  return out;
}

export async function savePaymentVoucher(
  v: PaymentVoucherInput,
): Promise<string> {
  const learned = learnFlags();
  const fields = {
    StationId: stationOf(v.vlcid),
    FarmerId: String(v.farmerId),
    
    FarmerMasterCode: String(toNumber(v.farmerCode || v.farmerId)),
    EntryDate: apiDate(v.date),
    Amount: String(toNumber(v.amount)),
    DeductionType: String(v.deductionType),
    PaymentMode: String(modeNumber(v.paymentMode, v.ledgerType)),
    Flag: learned.flag,
    TransactionFlag: learned.txn,
    Narration: v.narration.trim() || "0",
  };
  const message = await saveVoucherPayload(
    SAVE_PATH,
    fields,
    async () => (await getPaymentVouchers(v.vlcid, v.date)).length,
    "PaymentVoucher",
  );
  clearRequestMemo();
  return message;
}

export async function deletePaymentVoucher(
  id: string,
  vlcid?: string,
  date?: string,
): Promise<string> {
  const num = /^\d+$/.test(id) ? Number(id) : id;
  const row = { ...(RAW_ROWS.get(id) ?? {}), Id: num, StationId: vlcid ?? "" };
  const message = await deleteVoucherById({
    key: "PaymentVoucher",
    deletePath: PAYMENT_DELETE_PATH,
    savePath: SAVE_PATH,
    id,
    row,
    ...(vlcid && date
      ? {
          stillThere: async () =>
            (await getPaymentVouchers(vlcid, date)).some((r) => r.id === id),
        }
      : {}),
  });
  clearRequestMemo();
  return message;
}