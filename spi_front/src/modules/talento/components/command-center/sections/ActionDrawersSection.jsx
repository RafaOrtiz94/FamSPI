import React from "react";
import Modal from "../../../../../core/ui/components/Modal";
import PersonnelRequestReview from "../../workspace/PersonnelRequestReview";
import PersonnelRequestForm from "../../../../../core/ui/widgets/PersonnelRequestForm";

const ActionDrawersSection = ({
  createDrawerOpen = false,
  directVacancy = false,
  onCloseCreateDrawer,
  onRequestCreated,
  reviewModeOpen = false,
  reviewRequestData = null,
  canApprovePersonnel = false,
  onCloseReview,
  onRequestReviewed,
}) => (
  <>
    {/* PersonnelRequestForm ya se pinta como modal propio (portal): no envolver en <Modal> */}
    {createDrawerOpen && (
      <PersonnelRequestForm
        isModal
        directVacancy={directVacancy}
        onClose={onCloseCreateDrawer}
        onSuccess={onRequestCreated}
      />
    )}

    <Modal
      isOpen={reviewModeOpen && Boolean(reviewRequestData)}
      onClose={onCloseReview}
      title="Revisar solicitud"
      maxWidth="max-w-4xl"
    >
      {reviewRequestData && (
        <PersonnelRequestReview
          request={reviewRequestData}
          onRequestCancel={onCloseReview}
          onRequestUpdate={onRequestReviewed}
          canApprove={canApprovePersonnel}
        />
      )}
    </Modal>
  </>
);

export default ActionDrawersSection;
