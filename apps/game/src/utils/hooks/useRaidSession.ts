import { useStartRaid } from "./raidSessionUtils";
import { useExtractRaid } from "./useExtractRaid";

export {
  lastRaidSummaryKey,
  raidActionInput,
  type StartRaidInput,
  type StartRaidLoadoutInput,
  useStartRaid,
} from "./raidSessionUtils";
export { useExtractRaid } from "./useExtractRaid";

export const useRaidSession = () => {
  const startRaid = useStartRaid();
  const extractRaid = useExtractRaid();
  return { startRaid, extractRaid };
};
