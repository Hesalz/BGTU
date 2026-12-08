import { Controller, MessageEvent, Sse } from '@nestjs/common';
import { Observable } from 'rxjs';
import { RealtimeEventsService } from './realtime-events.service';

@Controller()
export class RealtimeController {
  constructor(private readonly events: RealtimeEventsService) {}

  @Sse('events')
  eventsStream(): Observable<MessageEvent> {
    return this.events.stream();
  }
}
