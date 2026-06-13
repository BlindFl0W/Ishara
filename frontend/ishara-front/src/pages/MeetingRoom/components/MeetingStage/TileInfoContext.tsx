import { createContext, useContext } from "react";

export interface TileInfo {
  name: string;
  avatarUrl: string | null;
}

export type GetTileInfo = (identity: string) => TileInfo;

const defaultGetTileInfo: GetTileInfo = () => ({ name: "", avatarUrl: null });

/**
 * Provides a lookup from a LiveKit participant identity to backend-sourced
 * display info (name + avatar). The grid/carousel layouts clone the tile
 * template via `TrackRefContext`, so per-instance props aren't possible — the
 * tile reads this context instead.
 */
export const TileInfoContext = createContext<GetTileInfo>(defaultGetTileInfo);

export function useTileInfo(identity: string): TileInfo {
  const getTileInfo = useContext(TileInfoContext);
  return getTileInfo(identity);
}
