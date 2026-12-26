import { Box, CircuitBoard, Cpu, Fan, HardDrive, MemoryStick, SlidersHorizontal, Zap } from "lucide-react";
import type { ComponentItem } from "./types";

export const categoryIcons: Record<string, typeof Cpu> = {
  cpu: Cpu,
  gpu: CircuitBoard,
  motherboard: SlidersHorizontal,
  ram: MemoryStick,
  storage: HardDrive,
  cooling: Fan,
  psu: Zap,
  case: Box,
};

export function getComponentIcon(item: ComponentItem): typeof Cpu {
  const category = (
    item.categoryEntity?.slug ??
    item.category ??
    ""
  ).toLowerCase();
  const categoryName = (item.categoryEntity?.name ?? "").toLowerCase();
  if (category === "gpu" || /видеокарт|графическ/.test(categoryName))
    return CircuitBoard;
  if (category === "motherboard" || /материнск/.test(categoryName))
    return SlidersHorizontal;
  if (category === "ram" || /оперативн.*памят/.test(categoryName))
    return MemoryStick;
  if (category === "storage" || /накопител|ssd|hdd/.test(categoryName))
    return HardDrive;
  if (category === "cooling" || /охлажден|кулер/.test(categoryName)) return Fan;
  if (category === "psu" || /блок питания/.test(categoryName)) return Zap;
  if (category === "case" || /корпус/.test(categoryName)) return Box;
  return categoryIcons[category] ?? Cpu;
}
