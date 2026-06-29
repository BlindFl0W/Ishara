# Build stage
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /app
# Copy pom.xml first so the dependency download layer is cached separately.
# As long as pom.xml hasn't changed, Docker reuses this layer on every rebuild.
COPY pom.xml .
RUN mvn dependency:go-offline -B
# lombok.config must be present at compile time — it tells Lombok to copy Spring's @Qualifier onto
# generated constructors (without it, the presign MinioClient resolves to the @Primary internal
# client and presigned URLs point at the in-cluster minio:9000 host).
COPY lombok.config .
COPY src ./src
RUN mvn clean package -DskipTests

# Run stage
FROM eclipse-temurin:21-jre
# Run as a non-root system user to limit blast radius of any exploit
RUN adduser --system --no-create-home appuser
WORKDIR /app
COPY --from=build /app/target/*.jar app.jar
EXPOSE 8080
USER appuser
ENTRYPOINT ["java", "-jar", "app.jar"]