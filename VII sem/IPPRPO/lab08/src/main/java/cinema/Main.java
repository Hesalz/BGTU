package cinema;

import cinema.config.ApplicationConfig;
import cinema.config.ConfigurationException;
import cinema.model.Movie;
import cinema.model.Reservation;
import cinema.model.Session;
import cinema.repository.InMemoryTicketRepository;
import cinema.repository.TicketRepository;
import cinema.service.ReservationService;
import cinema.service.TicketService;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import io.micrometer.prometheusmetrics.PrometheusConfig;
import io.micrometer.prometheusmetrics.PrometheusMeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.file.Path;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.Map;

public class Main {
    private static final Logger LOGGER = LoggerFactory.getLogger(Main.class);
    private static final int PORT = 8081;
    private static final String CONFIG_OPTION = "--config";
    private static final String CHECK_CONFIG_OPTION = "--check-config";
    private static final String CHECK_CANCELLATION_OPTION = "--check-cancellation-key";
    private static final String CANCELLATION_KEY_VARIABLE = "CINEMA_CANCELLATION_KEY";

    private Main() {
    }

    public static void main(String[] args) throws IOException {
        ApplicationConfig config;
        try {
            config = ApplicationConfig.load(Path.of(readConfigPath(args)));
        } catch (ConfigurationException exception) {
            LOGGER.error("Configuration rejected: {}", exception.getMessage());
            throw exception;
        }

        if (contains(args, CHECK_CONFIG_OPTION)) {
            printConfigCheck(config);
            return;
        }
        if (contains(args, CHECK_CANCELLATION_OPTION)) {
            checkCancellationCredential();
            return;
        }

        Movie movie = new Movie(1, "Interstellar", 169, "Science Fiction");
        Session session = new Session(
                1, movie, LocalDateTime.of(2026, 9, 24, 19, 30),
                "Hall 1", 12.50, config.getHallCapacity()
        );

        TicketRepository repository = new InMemoryTicketRepository();
        PrometheusMeterRegistry registry = new PrometheusMeterRegistry(PrometheusConfig.DEFAULT);
        TicketService ticketService = new TicketService(repository, registry);
        ReservationService reservationService = new ReservationService(config);

        HttpServer server = HttpServer.create(new InetSocketAddress(PORT), 0);
        server.createContext("/metrics", exchange -> respond(exchange, 200, registry.scrape()));
        server.createContext("/api/status", exchange -> respond(exchange, 200,
                "Cinema monitoring application is running. Available seats: "
                        + session.getAvailableSeats()));
        server.createContext("/api/config", exchange -> respond(exchange, 200,
                "capacity=" + config.getHallCapacity()
                        + "; hold-minutes=" + config.getReservationHoldDuration().toMinutes()));
        server.createContext("/api/sell", exchange -> handleSale(exchange, ticketService, session));
        server.createContext("/api/reserve", exchange -> handleReservation(
                exchange, reservationService, session));
        server.createContext("/api/cancel", exchange -> handleCancellation(
                exchange, reservationService, session));
        server.setExecutor(null);
        server.start();

        LOGGER.info("Cinema application started on port {}", PORT);
        LOGGER.info("Status endpoint: http://localhost:{}/api/status", PORT);
        LOGGER.info("Metrics endpoint: http://localhost:{}/metrics", PORT);
        LOGGER.info("Example purchase: http://localhost:{}/api/sell?seat=5&buyer=John", PORT);
        LOGGER.info("Example reservation: http://localhost:{}/api/reserve?seat=1&customer=John", PORT);
        LOGGER.info("Example cancel: http://localhost:8081/api/cancel?seat=1&key=demo-secret", PORT);
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            server.stop(0);
            registry.close();
        }));
    }

    private static void printConfigCheck(ApplicationConfig config) {
        LOGGER.info("Configuration is valid: capacity={}, reservation hold={} minutes",
                config.getHallCapacity(), config.getReservationHoldDuration().toMinutes());
    }

    private static void checkCancellationCredential() {
        String key = System.getenv(CANCELLATION_KEY_VARIABLE);
        if (key == null || key.isBlank()) {
            throw new IllegalStateException(CANCELLATION_KEY_VARIABLE + " is required for cancellation");
        }
        LOGGER.info("Cancellation credential is available without exposing its value");
    }

    private static String readConfigPath(String[] args) {
        for (int index = 0; index < args.length - 1; index++) {
            if (CONFIG_OPTION.equals(args[index])) {
                return args[index + 1];
            }
        }
        String environmentPath = System.getenv("CINEMA_CONFIG");
        return environmentPath == null || environmentPath.isBlank()
                ? "config/dev.properties" : environmentPath;
    }

    private static boolean contains(String[] args, String option) {
        for (String argument : args) {
            if (option.equals(argument)) {
                return true;
            }
        }
        return false;
    }

    private static void handleSale(HttpExchange exchange, TicketService ticketService, Session session)
            throws IOException {
        if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())) {
            respond(exchange, 405, "Use GET");
            return;
        }

        Map<String, String> parameters = parseQuery(exchange.getRequestURI().getRawQuery());
        try {
            int seat = Integer.parseInt(parameters.getOrDefault("seat", ""));
            String buyer = parameters.getOrDefault("buyer", "");
            respond(exchange, 200, "Ticket sold: " + ticketService.sellTicket(
                    session, seat, buyer));
        } catch (NumberFormatException exception) {
            respond(exchange, 400, "Parameter 'seat' must be an integer");
        } catch (IllegalArgumentException exception) {
            respond(exchange, 400, "Purchase rejected: " + exception.getMessage());
        } catch (RuntimeException exception) {
            LOGGER.error("Unexpected purchase error", exception);
            respond(exchange, 500, "Internal application error");
        }
    }

    private static void handleReservation(HttpExchange exchange, ReservationService reservationService,
                                          Session session) throws IOException {
        if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())) {
            respond(exchange, 405, "Use GET");
            return;
        }
        Map<String, String> parameters = parseQuery(exchange.getRequestURI().getRawQuery());
        try {
            int seat = Integer.parseInt(parameters.getOrDefault("seat", ""));
            Reservation reservation = reservationService.reserve(session, seat,
                    parameters.getOrDefault("customer", ""));
            respond(exchange, 200, "Seat reserved until " + reservation.getExpiresAt());
        } catch (NumberFormatException exception) {
            respond(exchange, 400, "Parameter 'seat' must be an integer");
        } catch (IllegalArgumentException exception) {
            respond(exchange, 400, "Reservation rejected: " + exception.getMessage());
        }
    }

    private static void handleCancellation(HttpExchange exchange, ReservationService reservationService,
                                           Session session) throws IOException {
        if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())) {
            respond(exchange, 405, "Use GET");
            return;
        }
        Map<String, String> parameters = parseQuery(exchange.getRequestURI().getRawQuery());
        try {
            int seat = Integer.parseInt(parameters.getOrDefault("seat", ""));
            boolean cancelled = reservationService.cancel(session, seat,
                    parameters.get("key"), System.getenv(CANCELLATION_KEY_VARIABLE));
            respond(exchange, cancelled ? 200 : 403,
                    cancelled ? "Reservation cancelled" : "Cancellation rejected");
        } catch (NumberFormatException exception) {
            respond(exchange, 400, "Parameter 'seat' must be an integer");
        }
    }

    private static Map<String, String> parseQuery(String query) {
        Map<String, String> parameters = new HashMap<>();
        if (query == null || query.isEmpty()) {
            return parameters;
        }
        for (String pair : query.split("&")) {
            String[] parts = pair.split("=", 2);
            String key = URLDecoder.decode(parts[0], StandardCharsets.UTF_8);
            String value = parts.length > 1
                    ? URLDecoder.decode(parts[1], StandardCharsets.UTF_8) : "";
            parameters.put(key, value);
        }
        return parameters;
    }

    private static void respond(HttpExchange exchange, int status, String body) throws IOException {
        byte[] response = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "text/plain; charset=UTF-8");
        exchange.sendResponseHeaders(status, response.length);
        try (var output = exchange.getResponseBody()) {
            output.write(response);
        }
    }
}
