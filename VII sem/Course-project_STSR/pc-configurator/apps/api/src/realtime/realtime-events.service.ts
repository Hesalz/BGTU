import { Injectable, MessageEvent } from '@nestjs/common';
import { concat, Observable, of, Subject } from 'rxjs';

export type RealtimeResource = 'catalog' | 'categories' | 'configurations' | 'profile' | 'administration';
export type RealtimeChange = {
  resource: RealtimeResource;
  ownerId?: string;
  at: string;
};

/**
 * A small server-sent-events broker. Events contain no domain data: a client
 * uses its existing authorised REST request to reload only the affected view.
 */
@Injectable()
export class RealtimeEventsService {
  private readonly changes = new Subject<MessageEvent>();

  stream(): Observable<MessageEvent> {
    return concat(
      of({ type: 'connected', data: { at: new Date().toISOString() } }),
      this.changes.asObservable(),
    );
  }

  publish(resource: RealtimeResource, ownerId?: string): void {
    const data: RealtimeChange = { resource, ownerId, at: new Date().toISOString() };
    this.changes.next({ type: 'change', data });
  }
}
