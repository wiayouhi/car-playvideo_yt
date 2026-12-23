type IdentifiedTrack = { id: string; requestedNext?: boolean };

export function queueSnapshotFilter(room: { roomId: string; currentIndex: number; queue: IdentifiedTrack[] }) {
  return {
    roomId: room.roomId,
    currentIndex: room.currentIndex,
    $expr: {
      $eq: [
        { $map: { input: '$queue', as: 'track', in: '$$track.id' } },
        { $literal: room.queue.map((track) => track.id) },
      ],
    },
  };
}

export function nextRequestPosition<T extends IdentifiedTrack>(queue: T[], currentIndex: number): number {
  if (currentIndex < 0 || currentIndex >= queue.length) return queue.length;
  let position = currentIndex + 1;
  while (position < queue.length && queue[position].requestedNext) position++;
  return position;
}

export function moveQueuedTrackNext<T extends IdentifiedTrack>(queue: T[], currentIndex: number, targetId: string): T[] | null {
  const index = queue.findIndex((track) => track.id === targetId);
  if (currentIndex < 0 || index <= currentIndex) return null;
  const reordered = [...queue];
  const [target] = reordered.splice(index, 1);
  reordered.splice(nextRequestPosition(reordered, currentIndex), 0, { ...target, requestedNext: true });
  return reordered;
}

export function jumpToQueueTrack<T extends IdentifiedTrack>(queue: T[], currentIndex: number, targetId: string) {
  const targetIndex = queue.findIndex((track) => track.id === targetId);
  if (targetIndex < 0) return null;
  const reordered = [...queue];
  if (currentIndex < 0 || currentIndex >= queue.length) {
    const [target] = reordered.splice(targetIndex, 1);
    reordered.push(target);
    return { queue: reordered, currentIndex: reordered.length - 1 };
  }
  if (targetIndex === currentIndex) {
    return { queue: reordered, currentIndex: targetIndex };
  }
  const [target] = reordered.splice(targetIndex, 1);
  const insertionIndex = targetIndex < currentIndex ? currentIndex - 1 : currentIndex;
  reordered.splice(insertionIndex, 0, target);
  return { queue: reordered, currentIndex: insertionIndex };
}
