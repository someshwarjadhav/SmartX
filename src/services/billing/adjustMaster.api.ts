import { GLOBALS } from "../../lib/portal/global";
import { ApiError } from "../http/errors";


export interface AdjustAccount {
  id: string;
  name: string;
}

export interface AdjustData {
  auto: AdjustAccount[];
  manual: AdjustAccount[];
}

const scope = () => String(GLOBALS.plantid || GLOBALS.mccid || "default");
const storeKey = (headCode: string) => `${scope()}:${headCode}`;


const submitted = new Map<string, string[]>();

export const SEED_SAMPLE_DATA = true;

const SAMPLE: AdjustAccount[] = SEED_SAMPLE_DATA
  ? [
      { id: "1", name: "Geeta Pol Sangli Branch" },
      { id: "2", name: "Prajakta" },
      { id: "9", name: "Mudassar Sanadi" },
      { id: "10", name: "Sanika Jadhav" },
      { id: "11", name: "Diksha Admuthe" },
      { id: "14", name: "Gokul Firm" },
      { id: "15", name: "Tata Company" },
      { id: "16", name: "Ram Gopal Verma Vehicle Exp" },
      { id: "17", name: "Shivaji Patil" },
      { id: "18", name: "Sunita Kamble" },
      { id: "19", name: "Rahul Mane" },
      { id: "20", name: "Office Expense" },
      { id: "21", name: "Salary Payable" },
      { id: "26", name: "Amrendra" },
      { id: "27", name: "Aishwarya Patil" },
      { id: "28", name: "Shreya Otari" },
      { id: "29", name: "Aarav Sharma" },
      { id: "30", name: "Cash In Hand" },
      { id: "31", name: "Bank Of Maharashtra" },
      { id: "32", name: "sale account" },
      { id: "33", name: "Insurance Payable" },
    ]
  : [];

const DEFAULT_AUTO = 7;

export const byId = (a: AdjustAccount, b: AdjustAccount) =>
  a.id.localeCompare(b.id, undefined, { numeric: true });

export async function listAccounts(): Promise<AdjustAccount[]> {
  return SAMPLE.slice().sort(byId);
}

export async function getAdjust(headCode: string): Promise<AdjustData> {
  const all = await listAccounts();
  const saved = submitted.get(storeKey(headCode));
  const autoIds = new Set(
    saved ?? all.slice(Math.max(0, all.length - DEFAULT_AUTO)).map((a) => a.id),
  );
  return {
    auto: all.filter((a) => autoIds.has(a.id)),
    manual: all.filter((a) => !autoIds.has(a.id)),
  };
}

export async function saveAdjust(
  headCode: string,
  autoIds: string[],
): Promise<void> {
  if (!headCode) throw new ApiError("Select a deduction name first.", "config");
  submitted.set(storeKey(headCode), autoIds.slice());
}
