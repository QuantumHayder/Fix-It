Feature: Verify the 'Signup / Login' link navigates to the correct page
  Scenario: Verify the 'Signup / Login' link navigates to the correct page
    Given I am on the page
    When I click the 'Signup / Login' link
    Then I should be redirected to the login page https://automationexercise.com/login and see the title 'Login / Register'.