import React from "react";
import SectionNavigator from "./SectionNavigator";
import SectionContent from "./SectionContent";
import { useBusinessCaseWorkspaceOptional } from "./BusinessCaseWorkspaceContext";

const WorkspaceContent = ({
 selectedSection,
 businessCase,
 uiGuidance,
 onSectionSelect,
 onSectionSave,
 sectionCompleteness = {}
}) => {
 const workspace = useBusinessCaseWorkspaceOptional();
 const resolvedSelectedSection = selectedSection ?? workspace?.selectedSection;
 const resolvedBusinessCase = businessCase ?? workspace?.businessCase;
 const resolvedGuidance = uiGuidance ?? workspace?.uiGuidance;
 const resolvedSelect = onSectionSelect ?? workspace?.setSelectedSection;
 const resolvedSave = onSectionSave ?? workspace?.onSectionSave;
 const resolvedCompleteness = sectionCompleteness ?? workspace?.sectionCompleteness ?? {};

 return (
  <div className="min-w-0">
  <div className="flex min-w-0 flex-col gap-4 lg:flex-row">
 {/* Section Navigator - Left sidebar on desktop, Top on mobile */}
  <div className="w-full min-w-0 shrink-0 lg:w-[300px] xl:w-[320px]">
 <SectionNavigator
 selectedSection={resolvedSelectedSection}
 uiGuidance={resolvedGuidance}
 onSectionSelect={resolvedSelect}
 sectionCompleteness={resolvedCompleteness}
 />
 </div>

 {/* Section Content - Main area */}
  <div className="min-w-0 flex-1">
  <div className="min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white p-3 sm:p-5 lg:p-6">
 <SectionContent
 selectedSection={resolvedSelectedSection}
 businessCase={resolvedBusinessCase}
 uiGuidance={resolvedGuidance}
 onSectionSave={resolvedSave}
 />
 </div>
 </div>
 </div>
 </div>
 );
};

export default WorkspaceContent;
