import { ImportMilkCollection } from "../../../components/operations/ImportMilkCollection";
import { ReportPage, Reveal } from "../../../components/operations/ReportKit";
import { useCenters } from "../../../hooks/useSessionData";
import { getSession } from "../../../services/session";

const ImportFarmerCollection: React.FC = () => {
  const centers = useCenters();
  const ids = centers.length
    ? centers.map((c) => c.id)
    : (getSession()?.vlccIds ?? []);

  return (
    <ReportPage title="Import Farmer Collection">
      <Reveal delay={0.05}>
        <ImportMilkCollection centreIds={ids} />
      </Reveal>
    </ReportPage>
  );
};

export default ImportFarmerCollection;
