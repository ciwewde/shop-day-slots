import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.regex.*;
import java.util.stream.Collectors;

// Fictional data, no user records. A read-only loopback fixture for the JS test.
public final class DaySlots {
    static final ZoneId SHOP = ZoneId.of("Asia/Shanghai");
    private static final Pattern QUERY = Pattern.compile("day=(20[0-9]{2}-[0-9]{2}-[0-9]{2})");
    private static final DateTimeFormatter CLOCK =
        DateTimeFormatter.ofPattern("HH:mm:ss.SSS", Locale.ROOT).withZone(SHOP);

    static final class Slot {
        final String id;
        final Instant start;
        final int free;
        Slot(String id, String utc, int free) {
            this.id = id;
            this.start = Instant.parse(utc);
            this.free = free;
        }
        // Fixture IDs are ASCII literals. No client text enters this JSON.
        String json() {
            return String.format(Locale.ROOT,
                "{\"id\":\"%s\",\"at\":\"%s\",\"localTime\":\"%s\",\"left\":%d}",
                id, start, CLOCK.format(start), free);
        }
    }
    private static final List<Slot> ROWS = List.of(
        new Slot("A", "2026-12-31T15:59:59.999Z", 8),
        new Slot("B", "2026-12-31T16:00:00Z", 0),
        new Slot("C", "2026-12-31T23:30:00Z", 3),
        new Slot("D", "2027-01-01T01:30:00Z", 2),
        new Slot("E", "2027-01-01T15:59:59.999Z", 4),
        new Slot("F", "2027-01-01T16:00:00Z", 6)
    );
    static Instant midnight(LocalDate d) { return d.atStartOfDay(SHOP).toInstant(); }
    static String select(LocalDate date) {
        Instant lo = midnight(date);
        Instant hi = midnight(date.plusDays(1));
        String rows = ROWS.stream()
            .filter(s -> !s.start.isBefore(lo) && s.start.isBefore(hi))
            .sorted(Comparator.comparing((Slot s) -> s.start).thenComparing(s -> s.id))
            .map(Slot::json).collect(Collectors.joining(","));
        return String.format(Locale.ROOT,
            "{\"day\":\"%s\",\"zone\":\"%s\",\"from\":\"%s\",\"until\":\"%s\",\"items\":[%s]}",
            date, SHOP, lo, hi, rows);
    }
    private static void reply(HttpExchange ex, int code, String json) throws IOException {
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "application/json; charset=UTF-8");
        ex.getResponseHeaders().set("Cache-Control", "no-store");
        ex.sendResponseHeaders(code, bytes.length);
        try (OutputStream out = ex.getResponseBody()) { out.write(bytes); }
    }
    private static void query(HttpExchange ex) throws IOException {
        try {
            if (!"/slots".equals(ex.getRequestURI().getRawPath())) {
                reply(ex, 404, "{\"error\":\"route\"}");
                return;
            }
            if (!"GET".equals(ex.getRequestMethod())) {
                ex.getResponseHeaders().set("Allow", "GET");
                reply(ex, 405, "{\"error\":\"method\"}");
                return;
            }
            Matcher m = QUERY.matcher(Objects.toString(ex.getRequestURI().getRawQuery(), ""));
            if (m.matches()) {
                try {
                    LocalDate day = LocalDate.parse(m.group(1));
                    reply(ex, 200, select(day));
                    return;
                } catch (DateTimeException invalidDate) {
                    // The shape matched but the day does not exist.
                }
            }
            reply(ex, 400, "{\"error\":\"invalid_day\"}");
        } finally { ex.close(); }
    }
    public static void main(String[] args) throws IOException {
        HttpServer http = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 8);
        http.createContext("/slots", DaySlots::query);
        http.start();
        try {
            System.out.println(http.getAddress().getPort());
            System.out.flush();
            System.in.read();
        } finally { http.stop(0); }
    }
}
