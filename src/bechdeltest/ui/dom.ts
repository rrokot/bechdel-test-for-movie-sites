type Props = Partial<{
  className: string;
  textContent: string;
  title: string;
  value: string;
  type: string;
  role: string;
  ariaLive: string;
  ariaLabel: string;
  ariaBusy: string;
  hidden: boolean;
  popover: string;
  src: string;
  alt: string;
  referrerPolicy: string;
}>;

export const createElement = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  children: (Node | string)[] = [],
) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
