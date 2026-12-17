package cinema;

import cinema.config.ApplicationConfig;
import cinema.model.Movie;
import cinema.model.Session;
import cinema.service.ReservationService;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Properties;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ReservationServiceTest {

    @Test
    void shouldRejectReservationWhenConfiguredCapacityIsReached() {
        Session session = createSession(2);
        ReservationService service = new ReservationService(config("2", "10"));

        service.reserve(session, 1, "Anna");
        service.reserve(session, 2, "Peter");

        IllegalArgumentException exception = assertThrows(IllegalArgumentException.class,
                () -> service.reserve(session, 3, "Maria"));
        assertEquals("Seat 3 is unavailable", exception.getMessage());
    }

    @Test
    void shouldUseConfiguredHoldDuration() {
        Instant now = Instant.parse("2026-12-11T10:00:00Z");
        Clock clock = Clock.fixed(now, ZoneOffset.UTC);
        ReservationService service = new ReservationService(config("3", "2"), clock);

        assertEquals(now.plusSeconds(120), service.reserve(createSession(3), 1, "Anna").getExpiresAt());
    }

    @Test
    void shouldRequireConfiguredSecretForCancellation() {
        Session session = createSession(3);
        ReservationService service = new ReservationService(config("3", "2"));
        service.reserve(session, 1, "Anna");

        assertFalse(service.cancel(session, 1, "wrong", "test-secret"));
        assertTrue(service.cancel(session, 1, "test-secret", "test-secret"));
        assertEquals(3, session.getAvailableSeats());
    }

    private ApplicationConfig config(String capacity, String holdMinutes) {
        Properties properties = new Properties();
        properties.setProperty("cinema.hall.capacity", capacity);
        properties.setProperty("cinema.reservation.hold-minutes", holdMinutes);
        return ApplicationConfig.fromProperties(properties);
    }

    private Session createSession(int capacity) {
        Movie movie = new Movie(1, "Interstellar", 169, "Science Fiction");
        return new Session(1, movie, LocalDateTime.of(2026, 9, 24, 19, 30),
                "Hall 1", 12.50, capacity);
    }
}
