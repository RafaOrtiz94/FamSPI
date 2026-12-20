import React from "react";
import { PageHero as BasePageHero } from "../../../../core/ui/components/PageKit";

// Kit compartido en core/ui/components/PageKit; aqui solo el eyebrow por defecto de TH.
export { fadeUp, HeroButton, AnimatedTabs, EmptyIllustrated, SectionCard } from "../../../../core/ui/components/PageKit";

export function PageHero(props) {
  return <BasePageHero eyebrow="Talento Humano" {...props} />;
}
