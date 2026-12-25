import { Accordion as AccordionPrimitive } from "@base-ui/react/accordion";
import tw from "@styled-cva/react";
import type { ReactNode } from "react";
import { ChevronIcon } from "./icons";

export const Accordion = tw(AccordionPrimitive.Root)`divide-y`;

const Trigger = tw(AccordionPrimitive.Trigger)`
  group flex w-full cursor-pointer items-center justify-between gap-2 py-2.5 text-left text-xs
  outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset
`;
const Panel = tw(AccordionPrimitive.Panel)`
  h-(--accordion-panel-height) overflow-hidden transition-[height] duration-150
  data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none
`;

export const AccordionItem = ({
  value,
  title,
  children,
}: {
  value: string;
  title: string;
  children: ReactNode;
}) => (
  <AccordionPrimitive.Item data-slot="accordion-item" value={value}>
    <AccordionPrimitive.Header>
      <Trigger>
        {title}
        <ChevronIcon className="size-4 transition-transform group-data-panel-open:rotate-180" />
      </Trigger>
    </AccordionPrimitive.Header>
    <Panel>
      <div className="pb-3">{children}</div>
    </Panel>
  </AccordionPrimitive.Item>
);
